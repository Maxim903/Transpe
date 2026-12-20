import { readFile } from "node:fs/promises";
import path from "node:path";
import { firstDisplayedYear, periodYear } from "./services";

export type ReportRow = {
  country: string;
  requests: number;
  accounts: number;
  service: string;
  period: string;
  sourceFile: string;
};

function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let insideQuotes = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];

    if (character === '"') {
      if (insideQuotes && content[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (character === "," && !insideQuotes) {
      row.push(field);
      field = "";
    } else if ((character === "\n" || character === "\r") && !insideQuotes) {
      if (character === "\r" && content[index + 1] === "\n") {
        index += 1;
      }
      row.push(field);
      if (row.some((value) => value.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function numberFrom(value: string | undefined): number {
  const parsed = Number(value?.trim());
  // Certaines feuilles sources (Microsoft 2015-H2) contiennent des décimales parasites
  // issues de formules : un nombre de demandes ou de comptes est toujours entier.
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

function normalizationKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Variantes d'orthographe relevées dans les sources, ramenées à un nom unique.
const countryAliases: Record<string, string> = {
  beligum: "Belgium",
  "bosnia and herzegovina": "Bosnia and Herzegovina",
  "cote d ivoire": "Côte d’Ivoire",
  cypress: "Cyprus",
  korea: "South Korea",
  "korea republic of": "South Korea",
  "kosovo republic of": "Kosovo",
  macedonia: "North Macedonia",
  paraquay: "Paraguay",
  "russian federation": "Russia",
  "serbia incl kosovo": "Serbia (incl. Kosovo)",
  swizerland: "Switzerland",
  "taiwan province of china": "Taiwan",
  turkiye: "Turkey",
  uae: "United Arab Emirates",
  uk: "United Kingdom",
  urugay: "Uruguay",
  usa: "United States",
  venezuala: "Venezuela",
};

/** Renvoie le nom de pays harmonisé, ou null pour une ligne qui n'est pas un pays. */
export function normalizeCountry(value: string): string | null {
  const cleaned = value.replace(/\s+/g, " ").replace(/\*+$/, "").trim();

  // Notes de bas de page importées comme des pays (« * In early 2014, Turkey… »).
  if (!cleaned || cleaned.startsWith("*") || cleaned.length > 60) {
    return null;
  }
  if (/^total\b/i.test(cleaned)) {
    return null;
  }

  return countryAliases[normalizationKey(cleaned)] ?? cleaned;
}

// Les classeurs LERR de Microsoft ont changé de nom d'onglet presque chaque année.
// Avant 2017, Microsoft publiait une seule série (toutes demandes des forces de l'ordre),
// rattachée ici aux demandes pénales ; Skype, publié à part en 2013-H1, y est ajouté.
const microsoftServiceAliases: Record<string, string> = {
  "all microsoft services": "Criminal",
  "combined lerr": "Criminal",
  criminal: "Criminal",
  lerr: "Criminal",
  msft: "Criminal",
  sheet1: "Criminal",
  skype: "Criminal",
  total: "Criminal",
  "total 2": "Criminal",
  "total criminal": "Criminal",
  emergencies: "Emergency",
  "emergencies 2": "Emergency",
  "total emergencies": "Emergency",
  civil: "Civil",
  "civil legal requests": "Civil",
};

const serviceAliasesByEditor: Record<string, Record<string, string>> = {
  microsoft: microsoftServiceAliases,
};

export function normalizeService(value: string, editorSlug: string): string {
  const cleaned = value.trim();
  return serviceAliasesByEditor[editorSlug]?.[normalizationKey(cleaned)] ?? cleaned;
}

const reportFilesByEditor: Record<string, string> = {
  amazon: "Amazon_SIMULATION.csv",
  apple: "Apple_SIMULATION.csv",
  google: "Google_SIMULATION.csv",
  meta: "Meta_SIMULATION.csv",
  microsoft: "Microsoft_LERR_Master_All.csv",
};

const cloudActReportFilesByEditor: Record<string, string> = {
  amazon: "Amazon_CLOUD_Act_SIMULATION.csv",
  apple: "Apple_CLOUD_Act_SIMULATION.csv",
  google: "Google_CLOUD_Act_SIMULATION.csv",
  meta: "Meta_CLOUD_Act_SIMULATION.csv",
  microsoft: "Microsoft_CLOUD_Act_SIMULATION.csv",
};

async function loadReportsFromFile(
  fileName: string,
  editorSlug: string,
): Promise<ReportRow[]> {
  const csvPath = path.join(
    process.cwd(),
    "demande d'accord acces au données",
    "normalise",
    fileName,
  );
  const csv = await readFile(csvPath, "utf8");
  const [header = [], ...records] = parseCsv(csv);
  const columns = new Map(header.map((name, index) => [name, index]));
  const get = (record: string[], column: string) =>
    record[columns.get(column) ?? -1]?.trim() ?? "";
  const uniqueReports = new Map<string, ReportRow>();

  for (const record of records) {
    const country = normalizeCountry(get(record, "Country"));
    const rawService = get(record, "Service_Or_Type");
    const service = normalizeService(rawService, editorSlug);
    const sourceFile = get(record, "Source_File");
    const sourcePeriod = sourceFile.match(/-(\d{4})-(H[12])/i);
    const year = get(record, "Year_Period").match(/\d{4}/)?.[0];
    const period = sourcePeriod
      ? `${sourcePeriod[1]}-${sourcePeriod[2].toUpperCase()}`
      : year ?? get(record, "Year_Period");

    if (!country || !service || !period) {
      continue;
    }

    const report: ReportRow = {
      country,
      requests: numberFrom(get(record, "Total_Requests")),
      accounts: numberFrom(get(record, "Accounts_Specified")),
      service,
      period,
      sourceFile,
    };
    // L'onglet d'origine fait partie de la clé : deux onglets distincts (Microsoft et
    // Skype en 2013-H1) peuvent publier des valeurs identiques pour un même pays.
    const key = [
      period,
      rawService.toLocaleLowerCase("fr"),
      country.toLocaleLowerCase("fr"),
      report.requests,
      report.accounts,
    ].join("|");

    if (!uniqueReports.has(key)) {
      uniqueReports.set(key, report);
    }
  }

  return keepDisplayedYears([...uniqueReports.values()]);
}

/** Garde les années à partir de firstDisplayedYear, ou à défaut l'année la plus récente. */
function keepDisplayedYears(reports: ReportRow[]): ReportRow[] {
  const recent = reports.filter((report) => periodYear(report.period) >= firstDisplayedYear);
  if (recent.length > 0) return recent;

  const latestYear = Math.max(...reports.map((report) => periodYear(report.period)));
  return reports.filter((report) => periodYear(report.period) === latestYear);
}

export function loadEditorReports(editorSlug: string): Promise<ReportRow[]> {
  const fileName = reportFilesByEditor[editorSlug];
  return fileName ? loadReportsFromFile(fileName, editorSlug) : Promise.resolve([]);
}

export function loadCloudActReports(editorSlug: string): Promise<ReportRow[]> {
  const fileName = cloudActReportFilesByEditor[editorSlug];
  return fileName ? loadReportsFromFile(fileName, editorSlug) : Promise.resolve([]);
}

export function loadMicrosoftReports(): Promise<ReportRow[]> {
  return loadEditorReports("microsoft");
}
