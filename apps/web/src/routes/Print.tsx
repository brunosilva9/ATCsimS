/**
 * Las strips en papel.
 *
 * El ejercicio se sigue haciendo sobre la hoja: esta vista existe para imprimir las tiras y que
 * el alumno escriba encima, como en basedatos/referencia.jpeg. Todo lo que no sea la tira
 * desaparece al imprimir.
 *
 * El modo cambia QUE se imprime, no solo el texto de arriba:
 *
 *   - practica: la strip ya calculada, en dos tandas (APP y ACC), y el diagrama tiempo × punto.
 *   - prueba: la ficha EN BLANCO (`ExamStrip` en modo impreso, sin inputs), sin diagrama —
 *     el diagrama sale con las horas ya calculadas, y eso es exactamente la respuesta. Antes
 *     esta vista ignoraba el modo y siempre imprimia la strip resuelta, asi que un examen
 *     impreso salia con las respuestas puestas.
 *
 * En prueba, ademas, se puede pedir la clave en el mismo trabajo de impresion (una casilla,
 * apagada por defecto): sale en hojas aparte, con su propio aviso, con las strips resueltas Y
 * el diagrama — ahi si corresponde, es la copia del instructor. Practica no necesita una clave
 * separada: ahi la strip ya sale resuelta, no hay nada que separar.
 *
 * «Descargar Excel» baja lo mismo que se imprime, una hoja por bloque, apaisado y ajustado al
 * ancho de la página (export/printWorkbook.ts). En prueba respeta la casilla de la clave: sin
 * ella, el libro no trae las horas resueltas.
 */

import { useContext, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { formatHhmm } from '@brunosilva9/atcsims-core';
import type { Flight, Scenario } from '@brunosilva9/atcsims-core';

import { ExamStrip } from '../components/ExamStrip.js';
import { OperatorsContext } from '../components/OperatorsContext.js';
import { FlightProgressStrip } from '../components/FlightProgressStrip.js';
import { sectorRange } from '../components/stripData.js';
import { TimeFixDiagram } from '../components/TimeFixDiagram.js';
import { decodePayload } from '@brunosilva9/atcsims-core';
import type { ExerciseMode } from '@brunosilva9/atcsims-core';
import { printSheets } from '../export/printWorkbook.js';
import { downloadWorkbook, fileDate } from '../export/xlsx.js';
import { buildSampleScenario } from '../scenarios/sample.js';
import { useBuildContext } from '../state/buildContext.js';
import styles from './Print.module.css';

/*
 * En pantalla el diagrama vive en una caja con scroll: cabe cualquier duracion. En papel no hay
 * scroll, asi que se corta en hojas de un largo que quepa en una A4 apaisada. 45 filas (45
 * minutos, una fila por minuto) es lo que entra con margen para el encabezado y el titulo.
 */
const DIAGRAM_ROWS_PER_PAGE = 45;

interface DiagramPage {
  readonly startTime: number;
  readonly durationMin: number;
}

function diagramPages(scenario: Scenario): readonly DiagramPage[] {
  const totalRows = scenario.durationMin + 1; // TimeFixDiagram dibuja durationMin+1 filas
  const pageCount = Math.max(1, Math.ceil(totalRows / DIAGRAM_ROWS_PER_PAGE));
  return Array.from({ length: pageCount }, (_, i) => {
    const offset = i * DIAGRAM_ROWS_PER_PAGE;
    const rows = Math.min(DIAGRAM_ROWS_PER_PAGE, totalRows - offset);
    return { startTime: scenario.startTime + offset, durationMin: rows - 1 };
  });
}

function DiagramSection({ flights, scenario }: { flights: readonly Flight[]; scenario: Scenario }) {
  return (
    <section className={styles.diagramSection}>
      <h2 className={styles.subtitle}>Diagrama tiempo × punto</h2>
      {diagramPages(scenario).map((page, i) => (
        <div key={i} className={styles.diagramPage}>
          <TimeFixDiagram
            flights={flights}
            startTime={page.startTime}
            durationMin={page.durationMin}
            printable
          />
        </div>
      ))}
    </section>
  );
}

/** El nombre del ejercicio como parte de un nombre de archivo: sin espacios ni signos. */
function fileNamePart(name: string): string {
  const clean = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return clean === '' ? 'ejercicio' : clean;
}

export function Print() {
  const [params] = useSearchParams();
  const encoded = params.get('e');
  const [includeSolution, setIncludeSolution] = useState(false);
  const buildCtx = useBuildContext();
  const operators = useContext(OperatorsContext);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const { scenario, mode } = useMemo(() => {
    if (encoded !== null) {
      const decoded = decodePayload(encoded);
      if (decoded.ok) {
        return { scenario: decoded.payload.scenario, mode: decoded.payload.mode ?? 'practice' };
      }
    }
    return { scenario: buildSampleScenario(buildCtx).scenario, mode: 'practice' as ExerciseMode };
  }, [encoded, buildCtx]);

  useEffect(() => {
    document.title = `${scenario.name} — strips`;
  }, [scenario.name]);

  const downloadExcel = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const suffix = mode === 'exam' ? (includeSolution ? 'prueba-con-clave' : 'prueba') : 'practica';
      await downloadWorkbook(
        `${fileNamePart(scenario.name)}-${suffix}-${fileDate(new Date())}.xlsx`,
        printSheets(scenario, mode, includeSolution, operators)
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className={styles.sheet}>
      <div className={styles.toolbar}>
        <button type="button" className={styles.print} onClick={() => window.print()}>
          Imprimir
        </button>
        <button type="button" className={styles.excel} disabled={exporting} onClick={() => void downloadExcel()}>
          {exporting ? 'Preparando…' : 'Descargar Excel'}
        </button>
        {mode === 'exam' ? (
          <label className={styles.toggle}>
            <input
              type="checkbox"
              checked={includeSolution}
              onChange={(e) => setIncludeSolution(e.target.checked)}
            />
            Incluir la clave
          </label>
        ) : null}
        <span className={styles.hint}>A4 apaisado, sin márgenes de navegador.</span>
      </div>
      {exportError !== null ? (
        <p className={styles.exportError} role="alert">
          No se pudo armar el Excel: {exportError}. Vuelva a intentarlo; si persiste, imprima la hoja.
        </p>
      ) : null}

      <h1 className={styles.title}>
        {scenario.name.toUpperCase()} · {scenario.configuration} · RWY {scenario.runwayInUse} ·{' '}
        {formatHhmm(scenario.startTime)}
      </h1>

      {mode === 'exam' ? (
        <>
          <div className={styles.strips}>
            {scenario.flights.map((flight) => (
              <ExamStrip key={flight.id} flight={flight} variant="APP" />
            ))}
          </div>

          {includeSolution ? (
            <div className={styles.solution}>
              <p className={styles.solutionWarning}>
                Clave — solo para el instructor. No entregar junto con la ficha en blanco.
              </p>
              <div className={styles.strips}>
                {scenario.flights.map((flight) => (
                  <FlightProgressStrip key={flight.id} flight={flight} variant="APP" />
                ))}
              </div>
              <DiagramSection flights={scenario.flights} scenario={scenario} />
            </div>
          ) : null}
        </>
      ) : (
        <>
          {/* Primera tanda: el sector en que viene cada vuelo, hasta el fix puente. */}
          <div className={styles.strips}>
            {scenario.flights.map((flight) => (
              <FlightProgressStrip key={flight.id} flight={flight} variant="APP" {...sectorRange(flight, 0)} />
            ))}
          </div>

          {/* Segunda tanda: la copia del sector siguiente, como en la hoja de referencia: el fix
              anterior al puente, el puente y lo que sigue. */}
          <h2 className={styles.subtitle}>Sector siguiente</h2>
          <div className={styles.strips}>
            {scenario.flights.map((flight) => (
              <FlightProgressStrip
                key={flight.id}
                flight={flight}
                variant="ACC"
                {...sectorRange(flight, 1)}
              />
            ))}
          </div>

          <DiagramSection flights={scenario.flights} scenario={scenario} />
        </>
      )}
    </div>
  );
}
