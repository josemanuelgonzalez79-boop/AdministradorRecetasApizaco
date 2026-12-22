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

    public record ResumenPosicion(Integer position, Long cyclesCompleted, Double durationSeconds) {}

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
                null   // durationSeconds: pendiente SCADA
            )
        );
        // Una fila por posición visual. La vista cuenta cada ciclo según su PK,
        // incluso si otra posición de ejecución tiene el mismo cycle_number.
        Map<String, Integer> params = Map.of("processId", request.processId());
        List<ResumenPosicion> positionSummary = jdbc.query("""
            SELECT "position", cycles_completed, duration_seconds
            FROM public.pb_recipes_position_summary
            WHERE process_id = :processId
            ORDER BY "position"
            """, params, (rs, rowNum) -> {
                double seconds = rs.getDouble("duration_seconds");
                Double duration = rs.wasNull() ? null : seconds;
                return new ResumenPosicion(
                    rs.getInt("position"), rs.getLong("cycles_completed"), duration
                );
            });

        // Se separan las señales de ciclo de los registros de avance antiguos.
        // Las señales son hechos independientes; no se asigna agua o meta sin evidencia.
        List<ReporteBitacoraEvento> cycleEvents = jdbc.query("""
            SELECT process_id, visual_position, cycle_number, unit_name,
                   started_at AS event_time, 1 AS step, execution_position
            FROM public.pb_recipes_position_cycles
            WHERE process_id = :processId AND started_at IS NOT NULL
            UNION ALL
            SELECT process_id, visual_position, cycle_number, unit_name,
                   finished_at AS event_time, 5 AS step, execution_position
            FROM public.pb_recipes_position_cycles
            WHERE process_id = :processId AND finished_at IS NOT NULL
            ORDER BY event_time, execution_position, cycle_number, step
            """, params, (rs, rowNum) -> new ReporteBitacoraEvento(
                rs.getInt("process_id"), rs.getInt("visual_position"),
                rs.getInt("step"), rs.getString("event_time"),
                null, null, rs.getString("unit_name"), rs.getInt("cycle_number"),
                null, null, null
            ));

        return Map.of("data", eventos, "positionSummary", positionSummary,
                      "cycleEvents", cycleEvents);
    }
}

