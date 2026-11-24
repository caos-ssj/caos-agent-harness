# Oficina 3D

La sala se abre con `?prueba3d=1`. Para iniciar la aplicación de escritorio desde un terminal con sesión gráfica:

```sh
cd ~/proyectos/caos-agent-harness && ./web/node_modules/.bin/tauri dev --config '{"build":{"devUrl":"http://127.0.0.1:5173/?prueba3d=1"}}'
```

El contador FPS se puede leer en la cabecera. Para comprobar solo la web, el servidor del harness escucha normalmente en el puerto 8791 y `cd web && npm run dev` sirve la interfaz desde 5173.

Los siete puestos usan `/api/office/presence`. Una investigación requiere a la vez presencia trabajando y una tarea marcada en `running_tasks`. El balcón empieza tras 150 segundos con señal libre, usa un puesto a la vez y devuelve al investigador después de la pausa. El recorrido se interrumpe si cambia la señal. Con movimiento reducido se aplican las poses y ubicaciones sin desplazamiento animado.

El videowall muestra los totales del tablero y la transición más reciente disponible. Si una fuente falta, sus valores quedan como desconocidos. El menú de cada puesto usa la API del tablero para crear encargos con su cola y etiqueta, y para abrir entregas y trazas. Los puestos sin señal siguen accesibles con el teclado a través de la fila inferior.

La captura conectada se hizo sobre una copia SQLite del tablero. Las capturas con todos los personajes y el vídeo están rotulados como simulados. Las tomas de revisión no se usan para medir FPS. [Origen, licencias y clips](CREDITS.md).

## Pulido 2B

Usa la rueda para acercarte y arrastra la escena para moverla. Haz doble clic en la figura para verla de cerca. También puedes enfocar un puesto visible pulsando F sobre su botón en la fila inferior. Inicio (Home), 0 o «Vista general» recuperan el encuadre completo.

La iluminación se calcula con la hora de Bogotá. La escena cambia a día a las 06:00 y a noche a las 18:00. Cuando una cola trabaja sin etiqueta de investigación, su personaje aparece sentado en el puesto y teclea. Con movimiento reducido se conserva esa postura fija y el enfoque cambia en un paso.

## Vida del laboratorio · paso 2C

Cada puesto confirmado libre realiza su gesto cada 15 a 25 segundos mientras permanece junto al escritorio. Las fases de reposo son independientes. La gata acompaña una solicitud de atención, recorre la sala cuando hay trabajo y duerme sobre el cojín cuando los totales y la lista de orquestaciones se confirman vacíos. La luz de día proyecta los paños del ventanal en el suelo y los escritorios. Junto al sofá hay una lámpara independiente.

`GET /api/office/orchestration` consulta las ejecuciones activas del espacio de trabajo. La mesa muestra sus títulos de subtarea, colas asignadas y estados registrados. Los integrantes que tienen un puesto en la escena acuden a la mesa. Los demás conservan su nombre en la lista. Con movimiento reducido, los cambios de postura y ubicación se aplican en un paso y se omiten los ciclos de reposo y gestos.

Las capturas y el vídeo del paso 2C llevan un rótulo de simulación. La integración del endpoint se verifica con el motor de orquestación y ejecutores de prueba.

## Maqueta 3B · fase 1

La vista general usa perspectiva de 34°. «Planta» muestra el corte desde arriba y conserva la fuente de datos seleccionada. Con el doble clic o F se recupera el detalle del puesto. Las etiquetas de la vista general muestran nombre y estado. La etiqueta del puesto enfocado también muestra cuota y carga.

El botón «Rendimiento» o P abre la medición. «Intervalo» registra el tiempo entre fotogramas y «CPU» el tiempo desde el inicio del fotograma hasta terminar de enviar el trabajo a WebGL. El panel publica mediana y p95 en ventanas de aproximadamente 1,6 segundos. También identifica el renderizado por software, que tiene una pausa de 220 ms por diseño. La medición continua se suspende con movimiento reducido.

## Acabado 3B · fase 2

Los hologramas se alimentan de las ejecuciones que confirma el tablero. Una coordinación muestra el recuento de subtareas entregadas. En un encargo individual, el progreso es indeterminado mientras el motor carece de un porcentaje. El anillo representa las orquestaciones activas y el cerebro decorativo conserva su latido en reposo. La vista general del videowall muestra el dato prioritario para revisión. Al acercarse aparecen los totales y la actividad.

Media y Alta ajustan la escala de render, la frecuencia de sombras y la de pantallas tras dos ventanas bajo 50 FPS. El preset manual sigue seleccionado durante el ajuste interno. La recuperación empieza después de diez ventanas consecutivas a 58 FPS o más. P muestra la escala efectiva en cada ventana.

Para medir un efecto por separado, abre `?prueba3d=1&sim=1&medir=1`, fija Alta o Media y pulsa P. Repite el encuadre con `&sin=materiales`, `reflejos`, `cerebro`, `encargos`, `anillo`, `racks`, `ciudad` o `pantallas`. Mide con la ventana visible, el mismo reparto y la misma dimensión.
