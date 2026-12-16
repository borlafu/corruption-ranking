import { LegalPage, legalMetadata, linkClass } from "@/components/legal-page";
import { GRAPH_JSONLD_PATH, GRAPH_JSON_PATH, DATA_PATH, VOCAB } from "@/lib/jsonld";
import { graph } from "@/lib/records";
import { DATA_AUTHOR, DATA_LICENSE, DATA_LICENSE_NAME, SITE_URL, lastUpdatedISO } from "@/lib/site";

export const metadata = legalMetadata(
  DATA_PATH,
  "Datos abiertos",
  "Descarga los datos de España Corrupta en JSON y JSON-LD, bajo licencia CC BY 4.0, y consulta el vocabulario que usan.",
);

const acts = graph.causes.reduce((n, c) => n + c.acts.length, 0);
const kinds = [
  { kind: "clase", heading: "Clases" },
  { kind: "propiedad", heading: "Propiedades" },
] as const;

/** The downloads and the vocabulary their JSON-LD uses: each term's IRI is an anchor on this page. */
export default function DataPage() {
  return (
    <LegalPage title="Datos abiertos" updated={lastUpdatedISO}>
      <p>
        Los datos que elabora esta web (los actos judiciales de cada causa, su estructura y los resúmenes) se pueden
        descargar y reutilizar, también para entrenar o consultar sistemas de inteligencia artificial, bajo licencia{" "}
        <a href={DATA_LICENSE} rel="license" className={linkClass}>
          {DATA_LICENSE_NAME}
        </a>
        . Para reutilizarlos hay que citar a {DATA_AUTHOR.name}, enlazar a {SITE_URL} y a la licencia, e indicar si
        se han modificado.
      </p>
      <p>
        Las citas textuales que respaldan cada acto son de sus fuentes (tribunales, boletines oficiales y prensa): se
        incluyen como cita, con su enlace, y la licencia no las cubre.
      </p>

      <h2>Descargas</h2>
      <ul>
        <li>
          <a href={GRAPH_JSON_PATH} className={linkClass}>
            graph.json
          </a>
          : el modelo tal como se guarda. {graph.people.length} personas, {graph.causes.length} causas,{" "}
          {graph.courts.length} tribunales y {acts} actos judiciales, cada acto con sus fuentes y la cita textual que
          lo respalda.
        </li>
        <li>
          <a href={GRAPH_JSONLD_PATH} className={linkClass}>
            graph.jsonld
          </a>
          : los mismos datos como datos enlazados (JSON-LD), con la situación actual de cada persona en cada causa. Sin
          las citas.
        </li>
      </ul>
      <p>
        Un acto marcado como no verificado viene de los registros anteriores: su fecha es aproximada y aún no tiene
        fuente propia. La situación de una persona en una causa (estado, delitos, pena) no se guarda: se calcula a
        partir de sus actos. El identificador de un acto es su posición en la causa y puede cambiar si se añade uno
        anterior.
      </p>

      <h2>Vocabulario</h2>
      <p>
        El JSON-LD usa schema.org para lo que ya tiene nombre (personas, organizaciones) y estos términos propios, con
        el prefijo <code>ec:</code>, para las causas y los actos judiciales.
      </p>
      {kinds.map(({ kind, heading }) => (
        <section key={kind}>
          <h3 className="pt-2 font-semibold">{heading}</h3>
          <dl className="mt-2 space-y-2 text-sm">
            {VOCAB.filter((v) => v.kind === kind).map((v) => (
              <div key={v.term} id={v.term}>
                <dt className="font-mono">ec:{v.term}</dt>
                <dd className="text-muted-foreground">{v.description}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </LegalPage>
  );
}
