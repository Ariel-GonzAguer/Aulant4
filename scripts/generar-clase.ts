#!/usr/bin/env node
/**
 * Genera una clase sintética grande para probar Aula con contexto largo:
 * consigna + rúbrica + 30 entregas (~120 KB de texto) en samples/clase-grande/.
 *
 * Todo es sintético y determinista (semilla fija), con patrones sembrados
 * a propósito para que el diagnóstico de clase tenga algo real que encontrar:
 * - un error conceptual repetido en ~6 entregas (confunden evaporación y condensación);
 * - dos pares de entregas sospechosamente parecidas (7/8 y 12/19);
 * - una entrega (22) casi copiada de la 5;
 * - calidades variadas: fuertes, medias y flojas, con y sin evidencia citada.
 *
 * Uso: node scripts/generar-clase.ts [destino]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

/* PRNG determinista (mulberry32), una instancia por entrega para reproducibilidad. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length)]!;
function pickN<T>(r: () => number, xs: T[], n: number): T[] {
  const copy = [...xs];
  const out: T[] = [];
  while (out.length < n && copy.length > 0) {
    out.push(...copy.splice(Math.floor(r() * copy.length), 1));
  }
  return out;
}

const NOMBRES = [
  'Valentina Ruiz', 'Mateo Sosa', 'Camila Ferreyra', 'Thiago Duarte', 'Julieta Acuña',
  'Franco Molina', 'Sofía Bravo', 'Lautaro Ibáñez', 'Martina Quiroga', 'Benjamín Peralta',
  'Delfina Ríos', 'Santino Vega', 'Olivia Medina', 'Emiliano Cabrera', 'Renata Salgado',
  'Tomás Ledesma', 'Catalina Aguirre', 'Facundo Ojeda', 'Luana Maldonado', 'Joaquín Etcheverry',
  'Mora Giménez', 'Iván Barrios', 'Antonella Vera', 'Gael Romero', 'Paulina Navarro',
  'Dylan Correa', 'Bianca Escobar', 'Nicolás Paredes', 'Alma Figueroa', 'Bruno Cáceres',
];

const APERTURAS = [
  'El agua de la ciudad sigue un circuito más largo de lo que parece.',
  'Cuando abrimos la canilla, el agua ya hizo un viaje largo.',
  'El ciclo del agua no se detiene en los límites de la ciudad.',
  'La ciudad cambia el recorrido natural del agua.',
  'El agua que usamos hoy es la misma que existía hace millones de años.',
  'Detrás de cada canilla hay una cadena de plantas, cañerías y decisiones.',
];

const CICLO_OK = [
  'El agua se evapora de los ríos, del suelo y de los tanques al calentarla el sol, y sube como vapor.',
  'Ese vapor se enfría en altura, se condensa y forma las nubes.',
  'Cuando las gotas crecen, cae la lluvia sobre la ciudad y el campo.',
  'Parte del agua se infiltra y alimenta las napas; otra parte escurre por los desagües.',
  'La planta potabilizadora toma agua del río, la clarifica, la filtra y la desinfecta antes de distribuirla.',
  'Después de usarse, el agua cloacal va a la planta de tratamiento y vuelve al río con otra calidad.',
  'Entre la toma y la casa, la red mantiene la presión para que no entren contaminantes.',
];

/* Error sembrado: presentar la condensación como si fuera evaporación (o al revés). */
const CICLO_CONFUNDIDO = [
  'El agua se condensa del río por el calor del sol y sube a las nubes como vapor.',
  'Cuando el vapor se evapora en altura, se enfría y forma las gotas de las nubes.',
  'Las nubes se forman porque el líquido se evapora al tocar el aire frío de la altura.',
];

const EVIDENCIAS = [
  'como dice la carpeta, "el 68% del agua potable de la región sale del río"',
  'la lectura lo marca con números: "cada persona de la ciudad usa cerca de 180 litros por día"',
  'en el capítulo 3 está la frase que mejor lo resume: "sin tratamiento, el río devuelve lo que le tiramos"',
  'la lectura advierte que "las pérdidas de red pueden superar el 30% del volumen producido"',
];

const MEDIDAS_OK = [
  'reparar las pérdidas de red, porque un tercio del agua potable se pierde antes de llegar a las casas',
  'colocar dispositivos ahorradores en canillas y duchas de los edificios públicos',
  'separar el agua de lluvia para regar parques, como ya prueba el polideportivo',
  'medir el consumo por cuadra para detectar fugas grandes en horas',
  'campañas de bajada de consumo en verano, cuando el sistema llega al límite',
];

const MEDIDAS_FLOJAS = [
  'cuidar el agua', 'no desperdiciar', 'concienciar a la gente', 'usar mejor el recurso',
];

const CIERRES_OK = [
  'Cuidar el agua urbana es, sobre todo, cuidar el río donde termina el circuito.',
  'Si el circuito lo hacemos todos, la ciudad puede devolver al río un agua mejor de la que recibe.',
  'El circuito cierra en casa: lo que ahorramos en la canilla no hay que bombearlo ni sacarlo del río.',
];

const CIERRES_FLOJOS = [
  'En conclusión, el agua es importante para la vida.',
  'Por eso hay que cuidar el agua siempre.',
  'Este es el ciclo del agua y por eso es importante.',
];

const RUIDO = [
  'Mi abuela dice que antes llovía distinto, y en parte tiene razón: la ciudad agranda las lluvias cortas.',
  'El año pasado hubo inundación en la zona baja, y eso también tiene que ver con el escurrimiento.',
  'En la salida al tanque vimos los filtros de arena de cerca; se veía el agua entrar turbia y salir clara.',
  'Un dato que me sorprendió es que la red de agua llega a casi todos los barrios, pero la cloacal no.',
  'Los tanques de agua de los edificios también son parte del sistema, aunque no lo notemos.',
  'El profesor contó que el río puede tardar días en recuperarse de un vuelco cloacal.',
  'En el mapa que pegamos en el cuaderno se ve que la toma de agua está aguas arriba de dos plantas industriales.',
  'La guía de la carpeta trae un cuadro con los consumos por barrio, y la diferencia entre barrios es enorme.',
  'Cuando llueve mucho, la planta de tratamiento trabaja al límite porque entra agua de lluvia por los desagües.',
  'En el recorrido nos explicaron que el olor del río después de una crecida viene de los sedimentos.',
  'El chapón de la plaza tiene un cartel que pide no dejar la canilla abierta mientras se enjabiona el auto.',
  'Mi vecino junta agua de lluvia para regar, y según la lectura eso reduce la demanda de red en verano.',
];

/* Párrafos de desarrollo para acercar cada entrega al largo pedido (500-800 palabras). */
const DESARROLLO = [
  'Si uno sigue el recorrido completo, entiende por qué un problema chico en cualquier tramo termina afectando a todos los demás tramos.',
  'La ciudad toma agua de un río que también recibe lo que la ciudad devuelva, así que el final del circuito condiciona el principio del siguiente.',
  'Las plantas potabilizadoras están pensadas para agua con cierta calidad de entrada: si el río llega más sucio, el costo de potabilizar sube para todos.',
  'El escurrimiento urbano arrastra aceite, arena y basura que nadie trata, y esa mezcla entra al río después de cada tormenta fuerte.',
  'Las napas cercanas a los arroyos entubados muestran contaminación que no se ve a simple vista, pero aparece en los análisis de rutina.',
  'Un pico de consumo en verano puede dejar presión baja en los pisos altos, y eso se confunde a veces con "no hay agua", cuando en realidad la red no banca la demanda.',
  'Las pérdidas de red no se ven: son fugas enterradas o conexiones viejas, y por eso los planes de reemplazo de cañerías se financian con lo que dejan de perder.',
  'El agua cloacal tratada vuelve al río con estándares que, si se cumplen, no dañan el ecosistema; el problema aparece cuando alguna planta queda fuera de servicio.',
  'El tratamiento tiene etapas y cada una cumple una función: retirar sólidos, clarificar, filtrar y desinfectar; saltarse una etapa se nota en el resultado final.',
  'La educación importa, pero sola no alcanza: sin medición ni mantenimiento, el ahorro individual se diluye en la red.',
  'Los arroyos que cruzan la ciudad funcionan como desagües pluviales, y la mayoría de la gente ni sabe que ahí debajo corre agua que va a parar al mismo río.',
  'El cambio climático complica la planificación: hay menos lluvias finas y más tormentas cortas, y la infraestructura estaba diseñada para el patrón viejo.',
  'El precio del agua no refleja su costo real, y esa distancia explica que se la trate como infinita hasta que falta.',
  'Los medidores individuales son polémicos, pero donde se instalaron el consumo bajó, porque el gasto colectivo nunca lo siente nadie en particular.',
  'La industria tiene obligaciones distintas a las domésticas, y los vuelcos controlados requieren permisos y monitoreo que no siempre se verifican.',
];

interface Nivel {
  parrafos: number;
  evidencia: number;
  medidas: number;
  confunde: boolean;
  cierreBueno: boolean;
}

/* Entregas que confunden evaporación con condensación (error común sembrado). */
const CONFUNDEN = new Set([2, 6, 11, 15, 24, 27]);
/* Copias: 8 se parece a 7, 19 a 12, y 22 es casi copia de 5. */
const SIMILARES: Record<number, { de: number; cambios: number }> = {
  8: { de: 7, cambios: 4 },
  19: { de: 12, cambios: 5 },
  22: { de: 5, cambios: 2 },
};

function nivelDe(i: number): Nivel {
  const r = rng(1_000 + i);
  const t = r();
  const fuerte = t > 0.66;
  const floja = t < 0.22;
  return {
    parrafos: fuerte ? 8 : floja ? 3 : 6,
    evidencia: fuerte ? 2 : floja ? 0 : r() > 0.4 ? 1 : 0,
    medidas: fuerte ? 2 : floja ? 0 : 1,
    confunde: CONFUNDEN.has(i),
    cierreBueno: fuerte || (!floja && r() > 0.5),
  };
}

function redactar(i: number): string {
  const r = rng(2_000 + i);
  const plan = nivelDe(i);
  const parrafos: string[] = [];

  parrafos.push(`${pick(r, APERTURAS)} ${pick(r, RUIDO)}`);

  const ciclo = plan.confunde
    ? [...pickN(r, CICLO_CONFUNDIDO, 1), ...pickN(r, CICLO_OK, 3)]
    : pickN(r, CICLO_OK, 4);
  parrafos.push(ciclo.join(' '));

  const evidencias = pickN(r, EVIDENCIAS, plan.evidencia);
  if (evidencias.length > 0) {
    parrafos.push(
      `Del texto de la carpeta se desprende algo concreto: ${evidencias.join('; y también, ')}. ` +
        'Con esos números se entiende por qué el circuito urbano exige tratamiento en los dos extremos.',
    );
  }

  const desarrollo = pickN(r, DESARROLLO, plan.parrafos >= 8 ? 5 : plan.parrafos >= 6 ? 3 : 1);
  for (let d = 0; d < desarrollo.length; d += 2) {
    parrafos.push(desarrollo.slice(d, d + 2).join(' '));
  }

  const medidas = pickN(r, MEDIDAS_OK, plan.medidas);
  if (medidas.length > 0) {
    parrafos.push(
      `Entre las medidas que propongo: ${medidas.join('; ')}. ` +
        'Ninguna es cara si se la compara con lo que cuesta arreglar después.',
    );
  } else {
    parrafos.push(
      `Para terminar, se me ocurren ideas como ${pick(r, MEDIDAS_FLOJAS)}, aunque no sé bien cómo implementarlas.`,
    );
  }

  if (plan.parrafos >= 8) parrafos.push(`${pick(r, RUIDO)} ${pick(r, RUIDO)}`);
  else if (plan.parrafos >= 6) parrafos.push(pick(r, RUIDO));
  parrafos.push(plan.cierreBueno ? pick(r, CIERRES_OK) : pick(r, CIERRES_FLOJOS));

  return parrafos.join('\n\n');
}

/* Cambios mínimos para simular "casi igual": sinónimos y una frase distinta. */
const SINONIMOS: [RegExp, string][] = [
  [/importante para la vida\./g, 'central para la vida.'],
  [/hay que cuidar/g, 'debemos cuidar'],
  [/también tiene que ver/g, 'además tiene que ver'],
  [/por eso es importante/g, 'por esa razón resulta clave'],
  [/me sorprendió/g, 'me llamó la atención'],
  [/no lo notemos/g, 'no lo veamos'],
];
function perturbar(texto: string, cambios: number, seed: number): string {
  const r = rng(seed);
  let out = texto;
  const aplicados: [RegExp, string][] = [];
  const pool = [...SINONIMOS];
  while (aplicados.length < cambios && pool.length > 0) {
    aplicados.push(...pool.splice(Math.floor(r() * pool.length), 1));
  }
  for (const [re, to] of aplicados) out = out.replace(re, to);
  return out;
}

const CONSIGNA = `# Consigna: el agua en la ciudad

**Entrega individual · 4° año · escrito de entre 500 y 800 palabras.**

A partir del capítulo 3 de la carpeta ("El ciclo urbano del agua") y de la salida al
tanque potabilizador, escribir un texto que:

1. explique el ciclo del agua en la ciudad, desde el río hasta el río otra vez;
2. cite al menos dos pasajes textuales de la carpeta, entre comillas;
3. proponga dos medidas concretas de cuidado del agua en la ciudad, con una
   justificación breve de cada una.

No vale copiar de internet ni de compañeros: el texto debe ser propio. Se evalúa con
la rúbrica de 10 puntos que está junto a esta consigna.
`;

const RUBRICA = `# Rúbrica (10 puntos)

| Criterio | Puntos |
|---|---|
| Comprensión del ciclo urbano del agua (río → planta → red → cloacal → río) | 0 a 3 |
| Uso de evidencia textual de la carpeta, citada entre comillas | 0 a 2 |
| Dos medidas concretas y justificadas | 0 a 2 |
| Claridad, organización y ortografía | 0 a 2 |
| Cumple formato: largo, individual, entrega en término | 0 a 1 |
`;

const dir = resolve(process.argv[2] ?? join(process.cwd(), 'samples', 'clase-grande'));
await mkdir(dir, { recursive: true });
await writeFile(join(dir, '00-consigna.md'), CONSIGNA);
await writeFile(join(dir, '01-rubrica.md'), RUBRICA);

const textos = NOMBRES.map((_, i) => redactar(i));
for (const [i, similar] of Object.entries(SIMILARES)) {
  const idx = Number(i);
  textos[idx] = perturbar(textos[similar.de]!, similar.cambios, 9_000 + idx);
}

let bytes = 0;
for (const [i, nombre] of NOMBRES.entries()) {
  const apellido = nombre.split(' ').pop()!.toLowerCase();
  const file = `${String(i + 2).padStart(2, '0')}-entrega-${apellido}.md`;
  const body = `# Entrega: el agua en la ciudad\n\n**Alumna/o:** ${nombre}\n\n${textos[i]}\n`;
  bytes += body.length;
  await writeFile(join(dir, file), body);
}
console.log(`clase generada en ${dir}: 30 entregas + consigna + rúbrica (${(bytes / 1024).toFixed(0)} KB de entregas)`);
