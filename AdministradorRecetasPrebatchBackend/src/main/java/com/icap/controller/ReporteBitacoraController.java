package com.icap.controller;

import com.icap.dto.ReporteBitacoraEvento;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * Endpoint independiente: no altera el controlador existente ni el SCADA.
 * Publica el avance histórico y los ciclos capturados por SCADA.
 */
@RestController
@RequestMapping("api/v1/recetPrebatch")
@RequiredArgsConstructor
public class ReporteBitacoraController {

    private final NamedParameterJdbcTemplate jdbc;

    public record ReporteRequest(Integer processId) {}

    public record ResumenPosicion(Integer position, Long cyclesCompleted, Double durationSeconds, Long cyclesOpen) {}

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    @PostMapping("reportLog")
    public Map<String, Object> reporteBitacora(@RequestBody ReporteRequest request) {
        if (request == null || request.processId() == null || request.processId() <= 0) {
            throw new IllegalArgumentException("processId es obligatorio y debe ser positivo");
        }

        List<ReporteBitacoraEvento> eventos = jdbc.query("""
            SELECT process_id, position, step, update_time, manual, water
            FROM public.pb_recipes_progress
            WHERE process_id = :processId
            ORDER BY update_time, position, step
            """, Map.of("processId", request.processId()), (rs, rowNum) ->
            new ReporteBitacoraEvento(
                rs.getInt("process_id"),
                rs.getInt("position"),
                rs.getInt("step"),
                rs.getString("update_time"),
                rs.getBoolean("manual"),
                (Double) rs.getObject("water"),
                null,  // unitName: pendiente SCADA
                null,  // cycleNumber: pendiente SCADA
                null,  // actualWaterKg: pendiente SCADA
                null,  // metaKg: pendiente SCADA
                null,  // durationSeconds
                null,  // eventCode
                null,  // waterAccumLiters
                null   // intervalSeconds: sin identificación de ciclo
            )
        );
        // Una fila por posición visual. La vista cuenta cada ciclo según su PK,
        // incluso si otra posición de ejecución tiene el mismo cycle_number.
        Map<String, Integer> params = Map.of("processId", request.processId());
        List<ResumenPosicion> positionSummary = jdbc.query("""
            SELECT s."position", s.cycles_completed, s.duration_seconds,
                   COALESCE(o.cycles_open, 0) AS cycles_open
            FROM public.pb_recipes_position_summary s
            LEFT JOIN (
                SELECT visual_position, COUNT(*) AS cycles_open
                FROM public.pb_recipes_position_cycles
                WHERE process_id = :processId
                  AND started_at IS NOT NULL AND finished_at IS NULL
                GROUP BY visual_position
            ) o ON o.visual_position = s."position"
            WHERE s.process_id = :processId
            ORDER BY s."position"
            """, params, (rs, rowNum) -> {
                double seconds = rs.getDouble("duration_seconds");
                Double duration = rs.wasNull() ? null : seconds;
                return new ResumenPosicion(
                    rs.getInt("position"), rs.getLong("cycles_completed"), duration,
                    rs.getLong("cycles_open")
                );
            });

        // Inicio/fin siguen saliendo de la fila original del ciclo. Se adjunta
        // la muestra de agua si coincide exactamente con ese evento. Las fases
        // intermedias se leen de la tabla nueva, sin duplicar inicio o fin.
        List<ReporteBitacoraEvento> cycleEvents = jdbc.query("""
            WITH ciclos AS (
                SELECT * FROM public.pb_recipes_position_cycles
                WHERE process_id = :processId
            ), eventos AS (
                SELECT c.process_id, c.visual_position, c.cycle_number, c.unit_name,
                       c.started_at AS event_time, 1 AS step, c.execution_position,
                       'start' AS event_code, e.water_accum_liters,
                       CAST(NULL AS double precision) AS duration_seconds
                FROM ciclos c
                LEFT JOIN public.pb_recipes_position_cycle_events e
                  ON e.process_id = c.process_id AND e.execution_position = c.execution_position
                 AND e.cycle_number = c.cycle_number AND e.event_code = 'start'
                 AND e.event_time = c.started_at
                WHERE c.started_at IS NOT NULL
                UNION ALL
                SELECT c.process_id, c.visual_position, c.cycle_number, c.unit_name,
                       c.finished_at, 5, c.execution_position,
                       'transferred', e.water_accum_liters,
                       EXTRACT(EPOCH FROM c.finished_at - c.started_at)::double precision
                FROM ciclos c
                LEFT JOIN public.pb_recipes_position_cycle_events e
                  ON e.process_id = c.process_id AND e.execution_position = c.execution_position
                 AND e.cycle_number = c.cycle_number AND e.event_code = 'transferred'
                 AND e.event_time = c.finished_at
                WHERE c.finished_at IS NOT NULL
                UNION ALL
                SELECT c.process_id, c.visual_position, c.cycle_number, c.unit_name,
                       e.event_time, 0, c.execution_position,
                       e.event_code, e.water_accum_liters, CAST(NULL AS double precision)
                FROM ciclos c
                JOIN public.pb_recipes_position_cycle_events e
                  ON e.process_id = c.process_id AND e.execution_position = c.execution_position
                 AND e.cycle_number = c.cycle_number
                WHERE e.event_code NOT IN ('start', 'transferred')
            )
            SELECT *, CASE WHEN event_code = 'start' THEN 0::double precision
                           ELSE EXTRACT(EPOCH FROM event_time - LAG(event_time) OVER (
                               PARTITION BY process_id, execution_position, cycle_number, unit_name
                               ORDER BY event_time,
                                        CASE WHEN event_code = 'start' THEN 0
                                             WHEN event_code = 'transferred' THEN 2
                                             WHEN event_code = 'END' THEN 3 ELSE 1 END, event_code
                           ))::double precision END AS interval_seconds
            FROM eventos
            ORDER BY event_time, execution_position, cycle_number,
                     CASE WHEN event_code = 'start' THEN 0
                          WHEN event_code = 'transferred' THEN 2
                          WHEN event_code = 'END' THEN 3 ELSE 1 END, event_code
            """, params, (rs, rowNum) -> {
                double seconds = rs.getDouble("duration_seconds");
                Double duration = rs.wasNull() ? null : seconds;
                double water = rs.getDouble("water_accum_liters");
                Double waterLiters = rs.wasNull() ? null : water;
                double interval = rs.getDouble("interval_seconds");
                Double intervalSeconds = rs.wasNull() ? null : interval;
                return new ReporteBitacoraEvento(
                    rs.getInt("process_id"), rs.getInt("visual_position"),
                    rs.getInt("step"), rs.getString("event_time"),
                    null, null, rs.getString("unit_name"), rs.getInt("cycle_number"),
                    null, null, duration, rs.getString("event_code"), waterLiters, intervalSeconds
                );
            });

        return Map.of("data", eventos, "positionSummary", positionSummary,
                      "cycleEvents", cycleEvents);
    }
}

