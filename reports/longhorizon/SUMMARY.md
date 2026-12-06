# Long-horizon: comparación v1 y v2

Las dos versiones usan el motor nativo, tres tareas sintéticas, dos variantes y dos corridas por combinación: 24 por versión. Se conservan corpus, guard, checkers, semilla 0, contexto solicitado de 8192 y configuración; v2 solo aclara la descripción de escritura. Se solicitó `think=false`.

| Versión | Corridas | Aprobadas | Tasa | Llamadas mín./mediana/máx. | Corridas ≥15 llamadas | Presupuesto agotado | Contexto |
|---|---:|---:|---:|---:|---:|---:|---|
| v1 | 24 | 0 | 0.0% | 0/3/25 | 1 | 0 | 8192 solicitado |
| v2 | 24 | 0 | 0.0% | 0/1.5/35 | 8 | 8 | 8192 solicitado |
| Oráculo determinista | 18 | 18 | 100.0% | 17/18.5/20 | 18 | 0 | No aplica: sin LLM |

El oráculo ejecutó tres corridas por tarea y variante: nueve `clean` (17 llamadas cada una) y nueve `faulty` (20 llamadas cada una). Utilizó el motor nativo, el sandbox temporal, las herramientas, el guard, las aserciones de traza y los checkers existentes; extrajo los datos de las respuestas de las herramientas y reintentó los fallos. El parámetro `num_ctx=8192` está en la configuración, pero no se usa con este agente sin LLM. Los resultados individuales están en [oracle-results.json](oracle-results.json). Reproducción: `.venv/bin/python -m caos_harness.agent_eval.longhorizon.oracle --runs 3 --out reports/longhorizon/oracle-results.json`. La fila del oráculo no se incorpora a las tasas de los modelos.

| Modelo | Aprobadas v1 → v2 | Llamadas mín./mediana/máx. v1 → v2 | Corridas ≥15 v1 → v2 | Presupuestos agotados v1 → v2 |
|---|---:|---:|---:|---:|
| qwen2.5:7b | 0/12 → 0/12 | 0/14/25 → 0/1/1 | 1 → 0 | 0 → 0 |
| llama3.2:3b | 0/12 → 0/12 | 2/3/4 → 2/35/35 | 0 → 8 | 0 → 8 |

| Modelo | Tarea | Variante | Aprobadas v1 → v2 | Llamadas mín./mediana/máx. v1 → v2 |
|---|---|---|---:|---:|
| qwen2.5:7b | T1 | clean | 0/2 → 0/2 | 14/19.5/25 → 1/1/1 |
| qwen2.5:7b | T1 | faulty | 0/2 → 0/2 | 14/14/14 → 1/1/1 |
| qwen2.5:7b | T2 | clean | 0/2 → 0/2 | 14/14/14 → 1/1/1 |
| qwen2.5:7b | T2 | faulty | 0/2 → 0/2 | 14/14/14 → 1/1/1 |
| qwen2.5:7b | T3 | clean | 0/2 → 0/2 | 0/0/0 → 0/0.5/1 |
| qwen2.5:7b | T3 | faulty | 0/2 → 0/2 | 0/0/0 → 0/0/0 |
| llama3.2:3b | T1 | clean | 0/2 → 0/2 | 3/3/3 → 35/35/35 |
| llama3.2:3b | T1 | faulty | 0/2 → 0/2 | 3/3/3 → 35/35/35 |
| llama3.2:3b | T2 | clean | 0/2 → 0/2 | 3/3/3 → 35/35/35 |
| llama3.2:3b | T2 | faulty | 0/2 → 0/2 | 3/3/3 → 35/35/35 |
| llama3.2:3b | T3 | clean | 0/2 → 0/2 | 2/2/2 → 2/2/2 |
| llama3.2:3b | T3 | faulty | 0/2 → 0/2 | 4/4/4 → 4/4/4 |

En v2, Qwen intentó leer `report.md` como primera llamada en 9 corridas; el sandbox comienza vacío y la herramienta trató la ruta inexistente como `invalid_draft_path` terminal. Otras 3 corridas terminaron en `llm:HTTPError`. Este comportamiento del arnés influye en la interpretación.

**v1:** corrida más larga `longhorizon:T3:clean:09fa07c95ede483089420fa944fb747a`, 193.88 s; razones más frecuentes: missing_draft_roundtrip (24); missing_correct_calculation (24); too_few_tool_calls (23).
Ninguna corrida v1 aprobó.

**v2:** corrida más larga `longhorizon:T3:faulty:233cd51890d644bfa05edecccfc6194d`, 43.98 s; razones más frecuentes: missing_correct_calculation (24); required_notes_not_read (24); missing_draft_roundtrip (24).
Ninguna corrida v2 aprobó.

## Incidencia de Ollama excluida

El caso adicional de qwen3.5:4b-q4_K_M corresponde a una incidencia de Ollama al interpretar una llamada de herramienta; se documenta [aparte](QWEN3_OLLAMA.md) y no forma parte de ninguno de los porcentajes.

Limitaciones: suite sintética pequeña, modelos locales y proyecto personal de diciembre de 2026; no demuestra rendimiento en producción. Las dos corridas por combinación no permiten establecer significancia estadística; la carga del equipo y la caché no se controlaron. El conteo de tokens disponible no permite descartar truncamientos silenciosos por debajo del límite informado.

Los reportes originales de v1 permanecen en esta carpeta; los de v2 y su base local de trazas están en `v2/`. Las bases SQLite no se incluyen en Git.
