import { AulaApp } from '../components/aula-app';
import { subqConfig } from '../lib/subq';

export default async function HomePage() {
  const config = subqConfig();

  return (
    <div>
      <title>Aula · corrección con criterio</title>
      <h1 className="max-w-3xl text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">
        Corregí una clase entera con el mismo criterio.
      </h1>
      <p className="mt-3 max-w-2xl text-base leading-relaxed text-ink-soft">
        Subí la consigna, la rúbrica y todas las entregas: por alumno tenés nota,
        desglose por criterio y feedback; a nivel clase, qué criterio quedó flojo,
        qué errores se repiten, qué reenseñar y qué entregas se parecen demasiado.
      </p>

      <AulaApp hasKey={config.hasKey} model={config.model} />
    </div>
  );
}

export const getConfig = async () => {
  return {
    render: 'dynamic',
  } as const;
};
