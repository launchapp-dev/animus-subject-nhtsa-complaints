import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-nhtsa-complaints";
const VERSION = "0.1.0";
const SUBJECT_KIND = "nhtsa.complaint";
const DEFAULT_API_URL = "https://api.nhtsa.gov";
const DEFAULT_MAKE = "Honda";
const DEFAULT_MODEL = "Accord";
const DEFAULT_MODEL_YEAR = "2020";

interface Config {
  apiUrl: string;
  make: string;
  model: string;
  modelYear: string;
  odiNumber?: string;
  localQuery?: string;
  limit: number;
}

interface ComplaintProduct {
  type?: string;
  productYear?: string | number;
  productMake?: string;
  productModel?: string;
  manufacturer?: string;
}

interface ComplaintRecord {
  odiNumber?: number | string;
  manufacturer?: string;
  crash?: boolean;
  fire?: boolean;
  numberOfInjuries?: number;
  numberOfDeaths?: number;
  dateOfIncident?: string;
  dateComplaintFiled?: string;
  vin?: string;
  components?: string;
  summary?: string;
  products?: ComplaintProduct[];
}

interface NhtsaResponse {
  Count?: number | null;
  count?: number | null;
  Results?: ComplaintRecord[];
  results?: ComplaintRecord[];
  Message?: string;
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeApiUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).trim().replace(/\/+$/, "") || fallback;
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readConfig(): Config {
  return {
    apiUrl: normalizeApiUrl(optionalEnv("NHTSA_COMPLAINTS_API_URL"), DEFAULT_API_URL),
    make: optionalEnv("NHTSA_COMPLAINTS_MAKE") ?? DEFAULT_MAKE,
    model: optionalEnv("NHTSA_COMPLAINTS_MODEL") ?? DEFAULT_MODEL,
    modelYear: optionalEnv("NHTSA_COMPLAINTS_MODEL_YEAR") ?? DEFAULT_MODEL_YEAR,
    odiNumber: optionalEnv("NHTSA_COMPLAINTS_ODI_NUMBER"),
    localQuery: optionalEnv("NHTSA_COMPLAINTS_LOCAL_QUERY"),
    limit: readPositiveInt(optionalEnv("NHTSA_COMPLAINTS_LIMIT"), 20, 100),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function normalized(value: string | number | undefined, maxLength = 64): string | undefined {
  const trimmed = value === undefined ? undefined : String(value).trim();
  if (!trimmed) return undefined;
  const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug.slice(0, maxLength).replace(/-+$/g, "") || undefined;
}

function complaintKey(record: ComplaintRecord): string {
  const key = record.odiNumber === undefined ? undefined : String(record.odiNumber).trim();
  if (!key) throw new Error("NHTSA complaint record is missing odiNumber");
  return key;
}

function nhtsaComplaintSubjectId(record: ComplaintRecord): string {
  return `${SUBJECT_KIND}:${encodePart(complaintKey(record))}`;
}

function parseNhtsaComplaintSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const odiNumber = decodePart(raw).trim();
  if (!odiNumber) throw new Error(`expected id '${SUBJECT_KIND}:<odiNumber>', got '${id}'`);
  return odiNumber;
}

function firstProduct(record: ComplaintRecord): ComplaintProduct | undefined {
  return record.products?.[0];
}

function timestampFromNhtsaComplaint(value: string | undefined, fallback = new Date().toISOString()): string {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (match) {
    const first = Number.parseInt(match[1] ?? "", 10);
    const second = Number.parseInt(match[2] ?? "", 10);
    const year = Number.parseInt(match[3] ?? "", 10);
    const month = first > 12 ? second : first;
    const day = first > 12 ? first : second;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

function nativeStatus(record: ComplaintRecord): string {
  if ((record.numberOfDeaths ?? 0) > 0) return "fatality";
  if ((record.numberOfInjuries ?? 0) > 0) return "injury";
  if (record.crash) return "crash";
  if (record.fire) return "fire";
  return "complaint";
}

function statusFromRecord(record: ComplaintRecord): SubjectStatus {
  return nativeStatus(record) === "complaint" ? "ready" : "in-progress";
}

function priorityFromRecord(record: ComplaintRecord): number {
  if ((record.numberOfDeaths ?? 0) > 0) return 1;
  if ((record.numberOfInjuries ?? 0) > 0) return 1;
  if (record.crash || record.fire) return 2;
  return 3;
}

function vehicleTitle(record: ComplaintRecord): string {
  const product = firstProduct(record);
  return [
    product?.productYear,
    product?.productMake,
    product?.productModel,
  ].filter(Boolean).join(" ");
}

function titleFromRecord(record: ComplaintRecord): string {
  return [`ODI ${complaintKey(record)}`, vehicleTitle(record), record.components].filter(Boolean).join(" - ");
}

function descriptionFromRecord(record: ComplaintRecord): string {
  const incident = [
    record.crash ? "crash" : undefined,
    record.fire ? "fire" : undefined,
    (record.numberOfInjuries ?? 0) > 0 ? `${record.numberOfInjuries} injuries` : undefined,
    (record.numberOfDeaths ?? 0) > 0 ? `${record.numberOfDeaths} deaths` : undefined,
  ].filter(Boolean).join(", ");
  return [incident ? `Incident flags: ${incident}` : undefined, record.summary].filter(Boolean).join(". ");
}

function labelsFromRecord(record: ComplaintRecord): string[] {
  const product = firstProduct(record);
  const labels = new Set<string>(["nhtsa", "vehicle-safety", "complaint", `status:${nativeStatus(record)}`]);
  const values: Array<[string, string | number | undefined]> = [
    ["manufacturer", record.manufacturer ?? product?.manufacturer],
    ["make", product?.productMake],
    ["model", product?.productModel],
    ["year", product?.productYear],
    ["component", record.components],
    ["product-type", product?.type],
  ];
  for (const [prefix, value] of values) {
    const slug = normalized(value, 48);
    if (slug) labels.add(`${prefix}:${slug}`);
  }
  if (record.crash) labels.add("crash");
  if (record.fire) labels.add("fire");
  if ((record.numberOfInjuries ?? 0) > 0) labels.add("injury");
  if ((record.numberOfDeaths ?? 0) > 0) labels.add("fatality");
  return [...labels];
}

function subjectUrl(record: ComplaintRecord): string {
  const product = firstProduct(record);
  const year = encodeURIComponent(String(product?.productYear ?? ""));
  const make = encodeURIComponent(product?.productMake ?? "");
  const model = encodeURIComponent(product?.productModel ?? "");
  if (year && make && model) return `https://www.nhtsa.gov/vehicle/${year}/${make}/${model}`;
  return "https://www.nhtsa.gov/report-a-safety-problem";
}

function subjectFromRecord(record: ComplaintRecord, fetchedAt = new Date().toISOString()): Subject {
  const product = firstProduct(record);
  return {
    id: nhtsaComplaintSubjectId(record),
    kind: SUBJECT_KIND,
    title: titleFromRecord(record),
    description: descriptionFromRecord(record),
    status: statusFromRecord(record),
    created_at: timestampFromNhtsaComplaint(record.dateComplaintFiled ?? record.dateOfIncident, fetchedAt),
    updated_at: timestampFromNhtsaComplaint(record.dateComplaintFiled ?? record.dateOfIncident, fetchedAt),
    labels: labelsFromRecord(record),
    assignee: record.manufacturer ?? product?.manufacturer ?? "NHTSA",
    url: subjectUrl(record),
    native_status: nativeStatus(record),
    priority: priorityFromRecord(record),
    custom: {
      odi_number: record.odiNumber,
      manufacturer: record.manufacturer,
      crash: record.crash,
      fire: record.fire,
      number_of_injuries: record.numberOfInjuries,
      number_of_deaths: record.numberOfDeaths,
      date_of_incident: record.dateOfIncident,
      date_complaint_filed: record.dateComplaintFiled,
      vin: record.vin,
      components: record.components,
      summary: record.summary,
      product_type: product?.type,
      product_year: product?.productYear,
      product_make: product?.productMake,
      product_model: product?.productModel,
      raw: record,
    },
  };
}

function listLimit(params: SubjectListParams, fallback: number): number {
  const value = params.limit;
  if (value === undefined || !Number.isFinite(value) || value < 1) return fallback;
  return Math.min(Math.trunc(value), fallback);
}

function matchesConfiguredFilters(config: Config, record: ComplaintRecord): boolean {
  if (!complaintKey(record)) return false;
  if (!config.localQuery) return true;
  const product = firstProduct(record);
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    record.odiNumber,
    record.manufacturer,
    record.components,
    record.summary,
    record.dateOfIncident,
    record.dateComplaintFiled,
    product?.productYear,
    product?.productMake,
    product?.productModel,
    product?.manufacturer,
  ].filter((value): value is string | number => value !== undefined && value !== null).join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, record: ComplaintRecord, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, record)) return false;
  const subject = subjectFromRecord(record);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((labelName) => labels.has(labelName))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((labelName) => labels.has(labelName))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

function resultsFromResponse(parsed: NhtsaResponse): ComplaintRecord[] {
  return parsed.results ?? parsed.Results ?? [];
}

class NhtsaComplaintsClient {
  constructor(private readonly config: Config) {}

  async requestJson(path: string, query: Record<string, string | number | undefined>): Promise<ComplaintRecord[]> {
    const url = new URL(`${this.config.apiUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`NHTSA complaints API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return resultsFromResponse(JSON.parse(text) as NhtsaResponse);
  }

  async list(): Promise<ComplaintRecord[]> {
    if (this.config.odiNumber) {
      return this.requestJson("/complaints/odinumber", { odinumber: this.config.odiNumber });
    }
    return this.requestJson("/complaints/complaintsByVehicle", {
      make: this.config.make,
      model: this.config.model,
      modelYear: this.config.modelYear,
    });
  }

  async get(odiNumber: string): Promise<ComplaintRecord> {
    const records = await this.requestJson("/complaints/odinumber", { odinumber: odiNumber });
    const record = records.find((candidate) => complaintKey(candidate) === odiNumber) ?? records[0];
    if (!record) throw new Error(`NHTSA complaint not found: ${odiNumber}`);
    return record;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: NhtsaComplaintsClient; config: Config } | null = null;
  const runtime = (): { client: NhtsaComplaintsClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new NhtsaComplaintsClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const records = await client.list();
      return {
        subjects: records
          .filter((record) => matchesFilters(config, record, params))
          .map((record) => subjectFromRecord(record))
          .slice(0, listLimit(params, config.limit)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client } = runtime();
      return subjectFromRecord(await client.get(parseNhtsaComplaintSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["complaint", "fire", "crash", "injury", "fatality"],
        status_dispatch_hints: [
          { native_status: "complaint", status: "ready" },
          { native_status: "crash", status: "in-progress" },
          { native_status: "fire", status: "in-progress" },
          { native_status: "injury", status: "in-progress" },
          { native_status: "fatality", status: "in-progress" },
        ],
        custom_fields: ["odi_number", "manufacturer", "crash", "fire", "number_of_injuries", "number_of_deaths", "date_of_incident", "date_complaint_filed", "vin", "components", "summary", "product_type", "product_year", "product_make", "product_model", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  NhtsaComplaintsClient,
  complaintKey,
  descriptionFromRecord,
  firstProduct,
  labelsFromRecord,
  listLimit,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  nhtsaComplaintSubjectId,
  parseNhtsaComplaintSubjectId,
  priorityFromRecord,
  resultsFromResponse,
  statusFromRecord,
  subjectFromRecord,
  timestampFromNhtsaComplaint,
  titleFromRecord,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "NHTSA vehicle complaints subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "NHTSA_COMPLAINTS_API_URL", description: `Optional NHTSA API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "NHTSA_COMPLAINTS_MAKE", description: `Optional vehicle make. Defaults to ${DEFAULT_MAKE}.`, required: false },
    { name: "NHTSA_COMPLAINTS_MODEL", description: `Optional vehicle model. Defaults to ${DEFAULT_MODEL}.`, required: false },
    { name: "NHTSA_COMPLAINTS_MODEL_YEAR", description: `Optional vehicle model year. Defaults to ${DEFAULT_MODEL_YEAR}.`, required: false },
    { name: "NHTSA_COMPLAINTS_ODI_NUMBER", description: "Optional ODI complaint number filter. When set, list uses the ODI lookup endpoint.", required: false },
    { name: "NHTSA_COMPLAINTS_LOCAL_QUERY", description: "Optional local text query applied to complaint rows after fetch.", required: false },
    { name: "NHTSA_COMPLAINTS_LIMIT", description: "Optional maximum complaint row count from 1 to 100. Defaults to 20.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
