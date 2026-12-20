# Aula

**Corrección con criterio.** Subí la consigna, la rúbrica y todas las entregas de una clase: Aula devuelve, por alumno, nota, desglose por criterio y feedback; y a nivel clase, qué criterio quedó flojo, qué errores se repiten, qué reenseñar y qué entregas se parecen demasiado.

**Demo de 30 segundos:** [español](demo/aula.mp4) · [English](demo/aula-en.mp4)

Entrada para la **Contextmaxxing Competition** (categoría Agent Workflow).

## Para quién es

Para maestras y maestros que corrigen una pila de trabajos. La corrección individual cansa y pierde consistencia: el criterio se aplica distinto según el orden y el humor. Aula lee todas las entregas juntas, con la misma rúbrica y el mismo criterio, y además da el diagnóstico de clase que ninguna corrección individual produce.

## Por qué necesita contexto largo

Comparar es imposible de a uno: dos entregas casi iguales solo se notan viéndolas juntas, y un criterio mal entendido por la mitad del curso solo aparece leyendo todas. La rúbrica, la consigna y cada entrega condicionan la lectura de las demás.

Aula manda la clase **entera en un solo pedido** a SubQ Savant, con cada documento numerado por línea, sin chunking, sin embeddings, sin base vectorial.

## Cómo usa SubQ Savant

- Modelo `subq-savant-1.4` por la API de SubQ (`https://api.subq.ai/v1`, compatible con OpenAI).
- Un system prompt define el rol, las reglas (consistencia entre alumnos, lenguaje para el alumno, no inventar) y un esquema JSON estricto ([`src/lib/aula.ts`](src/lib/aula.ts)).
- Un único mensaje de usuario con el corpus completo, cada documento con encabezado y líneas numeradas para poder citar.
- **Chequeos determinísticos después del modelo** ([`normalizeNotas`](src/lib/aula.ts)): cada criterio se recorta a su máximo, y la nota del alumno se **recalcula como la suma de los criterios**, nunca se confía en el total que escribió el modelo. El promedio se recomputa de las notas finales.
- Cada cita se verifica contra el documento fuente (documento, línea, texto en ± 2 líneas); las que fallan se marcan, nunca se dan por buenas.

## Qué devuelve

- **Resumen** de la clase.
- **Diagnóstico**: promedio, criterios más flojos, errores comunes, qué reenseñar, entregas sospechosamente parecidas.
- **Por alumno**: nota, criterios con nivel/puntos/máximo/comentario y cita, feedback, fortalezas y a mejorar.

## Uso

Requiere Node.js 22.18+ o 24 y una clave de SubQ.

```bash
npm install
export SUBQ_API_KEY=sk-...   # de https://console.subq.ai
npm run dev                 # http://localhost:3000
npm run audit -- samples/clase   # o por consola

# clase grande sintética (30 entregas): generarla y corregirla
npm run generar                    # escribe samples/clase-grande/
npm run audit -- samples/clase-grande --out out/clase-grande
```

## Clase de ejemplo

[`samples/clase/`](samples/clase) tiene una consigna, una rúbrica de 10 puntos y tres entregas ficticias de 4° año, una fuerte, una floja y una parcialmente copiada de la primera, para ver cómo el diagnóstico de clase señala el parecido.

![La interfaz con una corrección real](docs/captura-correccion.png)

## Un ejemplo real

[`docs/example-correccion.md`](docs/example-correccion.md) es la corrección real de la clase de ejemplo: notas 10 / 4 / 8, promedio 7.3, 9/9 citas verificadas y la copia parcial entre dos entregas detectada al leerlas juntas.

Sobre una clase más grande —[`samples/clase-grande/`](samples/clase-grande), consigna + rúbrica + 30 entregas generadas con patrones sembrados— la corrección de referencia real ([`docs/ejemplo-clase-grande.md`](docs/ejemplo-clase-grande.md)) devolvió las **30 notas con 24/24 citas verificadas**, promedio 6.6, los criterios más flojos, qué reenseñar y **5 pares de entregas sospechosamente parecidas** (uno sembrado a propósito: "párrafos casi idénticos de la línea 5 a la 21"), en un solo pedido de ~13k tokens de entrada: 1 intento, 147 segundos, 15.310 tokens de salida y 15.550 caracteres de razonamiento interno (`reasoning_effort: minimal`).

- Variables opcionales para corridas grandes: `SUBQ_MAX_TOKENS` (presupuesto de salida, por defecto 32k) y `SUBQ_REASONING_EFFORT` (por defecto `minimal`, el valor más bajo aceptado y el único que deja lugar seguro para la respuesta; `none` está rechazado por la API).

## Formatos y tests

- Entrada de texto: `.txt`, `.md`, `.csv`, `.json`, `.xml`, `.html`, `.log`, `.yaml`, **`.pdf`** (capa de texto extraída con `unpdf`) y **`.docx`** (texto extraído con `mammoth`; el `.doc` viejo, Word 97-2003, no está soportado).
- `npm test` corre los tests del núcleo: recálculo determinístico de notas, parseo, recorte de JSON y verificación de citas.
- El botón **Ver ejemplo** (o `/?example=1`) muestra la corrección real guardada en `docs/example-correccion.json` sin gastar una llamada.

## Cuando el modelo no devuelve nada

Savant razona internamente antes de responder y ese razonamiento se cobra contra el presupuesto de salida (tope real: 32k tokens). En corpus largos puede agotarlo y devolver una respuesta vacía. No es un problema de longitud de contexto: importa la dificultad de la tarea, no cuántos tokens entran.

Aula lo maneja en capas: el `reasoning_effort` por defecto es `minimal` en todos los pedidos (override con `SUBQ_REASONING_EFFORT`), la salida está acotada, y en el modo `auto` (default) hay una **corrección en dos fases**: un triaje corto de candidatos y una pasada de detalle que corrige todas las entregas verificando esos candidatos. Cada fase manda el paquete completo y tiene un reintento breve ("respondé solo con el JSON, máximo N ítems") si la respuesta vuelve vacía o no parseable. Se fuerza con `--two-phase` en el CLI.

Y también pasa lo inverso: una respuesta que crece demasiado. En la primera corrida real de la clase de 30, el feedback verboso por alumno cortó la respuesta a mitad del JSON (15 de 30 alumnos) y el informe salió con el aviso "parcial" en el encabezado. La corrección fue de producto, no de infraestructura: el prompt pide JSON compacto (comentarios en una frase, citas de hasta 12 palabras) y la misma clase entra completa, con margen.

## Estructura

```
src/
  lib/
    subq.ts        cliente de la API de SubQ (clave solo desde el entorno)
    corpus.ts      armado del corpus, numeración de líneas, límite de tamaño
    aula.ts        prompt, parseo, chequeos y verificación de citas
    audit.ts       una corrida con un reintento automático
  components/
    aula-app.tsx   interfaz completa
  pages/
    index.tsx
    _api/
      corregir.ts  POST /corregir
      sample.ts    GET /sample
scripts/
  audit.ts         CLI sobre una carpeta o archivos
  generar-clase.ts genera la clase grande sintética (npm run generar)
samples/
  clase/           consigna, rúbrica y entregas de ejemplo
  clase-grande/    consigna + rúbrica + 30 entregas (npm run generar)
```

Hecho con [Waku](https://waku.gg), React 19 y Tailwind CSS.

## Límites

- PDF (capa de texto) y `.docx` (`mammoth`) sí; el `.doc` viejo (Word 97-2003) no.
- Propone una nota; la decisión final es de la docente.
- Puede equivocarse al interpretar; las citas se verifican, las conclusiones no.
- No detecta plagio contra internet: solo parecidos dentro del paquete entregado.

## Licencia

GNU Affero General Public License v3.0 o posterior (ver [LICENSE](LICENSE)).
Copyright 2026 Ariel-GonzAguer.
Cualquiera puede usar y modificar Aula, pero si la despliega como servicio, las
mejoras vuelven a la comunidad: es la licencia que mejor protege un producto
que maneja datos de menores.
