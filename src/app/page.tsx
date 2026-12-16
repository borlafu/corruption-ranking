import { CaseLeaderboardPage } from "@/components/case-leaderboard-page";
import { toRow } from "@/lib/schema";
import { formatDate } from "@/lib/status-ui";
import { DATA_AUTHOR, DATA_LICENSE, FIRST_YEAR, SITE_DESCRIPTION, SITE_NAME, SITE_URL, lastReviewedISO, lastUpdatedISO } from "@/lib/site";
import { DATASET_ID, GRAPH_JSONLD_PATH, GRAPH_JSON_PATH, jsonLdScript } from "@/lib/jsonld";
import { suspects } from "@/lib/records";

// Server component in a static export: parsing and formatting run once at build time. Only the
// slim rows ride in this page's payload; each record's summary, sources and history are fetched
// from /detalle/<id>.json when its row is opened.
const rows = suspects.map(toRow);
const longDate = (iso: string) => (iso ? formatDate(iso, { day: "numeric", month: "long", year: "numeric" }) : "");
const lastUpdated = longDate(lastUpdatedISO);
const lastReviewed = longDate(lastReviewedISO);

/** The page *is* the dataset it describes, so the schema matches what is rendered. */
const datasetJsonLd = {
  "@context": "https://schema.org",
  "@id": DATASET_ID,
  "@type": "Dataset",
  name: SITE_NAME,
  description: SITE_DESCRIPTION,
  url: SITE_URL,
  inLanguage: "es",
  isAccessibleForFree: true,
  license: DATA_LICENSE,
  author: DATA_AUTHOR,
  creator: DATA_AUTHOR,
  temporalCoverage: `${FIRST_YEAR}/..`,
  dateModified: lastUpdatedISO,
  distribution: [
    { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${SITE_URL}${GRAPH_JSON_PATH}` },
    { "@type": "DataDownload", encodingFormat: "application/ld+json", contentUrl: `${SITE_URL}${GRAPH_JSONLD_PATH}` },
  ],
  keywords: ["corrupción", "España", "políticos imputados", "condenados por corrupción", "causas judiciales", "sentencias", "indultos"],
};

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(datasetJsonLd) }} />
      <CaseLeaderboardPage rows={rows} lastUpdated={lastUpdated} lastReviewed={lastReviewed} />
    </>
  );
}
