# Horneado de la consola central y tecnología del laboratorio

Desde la raíz de `caos-agent-harness`:

```sh
python3 web/tools/lab-bake/run.py --cache /tmp/caos-lab-assets
```

El comando usa `/usr/bin/blender` 4.0.2 en segundo plano, con Cycles en CPU. El exportador glTF requiere `python3-numpy` para la versión de Python que usa Blender. También se puede indicar un directorio externo de paquetes con `--python-deps`. Descarga y verifica las fuentes de la geometría estática con `origen.json`. Si una descarga falla, coloca el archivo de la publicación indicada en la caché y repite el comando. La caché debe estar fuera del repo. Las figuras animadas se cargan desde el recurso de la oficina que ya existe y conservan sus créditos.

`pilot.py` importa modelos CC0 de `kenney-furniture.zip`, `kenney-space-station.zip` y `kenney-space-kit.zip` y compone el pavimento técnico sin tarima elevada (`suelo`), la consola anodizada oscura con filos de plata CAOS y columna de núcleo (`consola`), las sillas (`asientos`), las estaciones holográficas y accesorios (`equipo`), los racks GPU con colectores de refrigeración líquida, las torres de la sala local (`qwen`, `llama`, `echo`), los bancos de escáner/osciloscopio y las bandejas de cables y tuberías (`tecnologia`), y el vidrio ahumado (`cristal`). Los puntos de los puestos coinciden con `Cast.ts` y `Typing.ts`. `bake.py` crea los UV de cada grupo, hornea la oclusión ambiental y calcula luz directa, sombras y rebotes por separado para día y noche con una única luz cálida héroe champán (`#EBD3BB`) y luces frías técnicas. Exporta una escena glTF, su búfer y los atlas en `web/public/prueba3d/piloto/`. Se mantienen el vidrio, el cerebro, los personajes, los monitores y los indicadores en tiempo real.

`horneado.json` registra los tiempos, los triángulos y el peso de cada atlas. Para medir una versión rápida en otra carpeta, añade `--atlas 512 --samples 7 --output /tmp/lab-vista-previa`. Para publicar la escena con la aplicación, ejecuta después `npm --prefix web run build`.
