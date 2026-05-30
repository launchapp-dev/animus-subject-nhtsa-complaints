import { describe, expect, it } from "vitest";
import {
  complaintKey,
  descriptionFromRecord,
  labelsFromRecord,
  listLimit,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  nhtsaComplaintSubjectId,
  parseNhtsaComplaintSubjectId,
  priorityFromRecord,
  statusFromRecord,
  subjectFromRecord,
  timestampFromNhtsaComplaint,
  titleFromRecord,
} from "./index";

const config = {
  apiUrl: "https://api.nhtsa.gov",
  make: "Honda",
  model: "Accord",
  modelYear: "2020",
  limit: 20,
};

const record = {
  odiNumber: 11739213,
  manufacturer: "Honda (American Honda Motor Co.)",
  crash: false,
  fire: false,
  numberOfInjuries: 0,
  numberOfDeaths: 0,
  dateOfIncident: "05/18/2026",
  dateComplaintFiled: "05/21/2026",
  vin: "1hgcv1f33la",
  components: "ENGINE",
  summary: "The consumer reported engine issues after recall service.",
  products: [
    {
      type: "Vehicle",
      productYear: "2020",
      productMake: "HONDA",
      productModel: "ACCORD",
      manufacturer: "Honda (American Honda Motor Co.)",
    },
  ],
};

describe("NHTSA complaint helpers", () => {
  it("builds ids and parses ids", () => {
    expect(complaintKey(record)).toBe("11739213");
    expect(nhtsaComplaintSubjectId(record)).toBe("nhtsa.complaint:11739213");
    expect(parseNhtsaComplaintSubjectId("nhtsa.complaint:11739213")).toBe("11739213");
    expect(parseNhtsaComplaintSubjectId("11739213")).toBe("11739213");
  });

  it("maps records to subjects", () => {
    const subject = subjectFromRecord(record, "2026-05-30T00:00:00.000Z");
    expect(subject.kind).toBe("nhtsa.complaint");
    expect(subject.title).toContain("ODI 11739213");
    expect(subject.status).toBe("ready");
    expect(subject.native_status).toBe("complaint");
    expect(subject.priority).toBe(3);
    expect(subject.custom?.odi_number).toBe(11739213);
  });

  it("formats dates, text, status, and priority", () => {
    expect(timestampFromNhtsaComplaint("05/21/2026")).toBe("2026-05-21T00:00:00.000Z");
    expect(timestampFromNhtsaComplaint("25/03/2021")).toBe("2021-03-25T00:00:00.000Z");
    expect(nativeStatus(record)).toBe("complaint");
    expect(nativeStatus({ ...record, crash: true })).toBe("crash");
    expect(statusFromRecord({ ...record, fire: true })).toBe("in-progress");
    expect(priorityFromRecord({ ...record, numberOfDeaths: 1 })).toBe(1);
    expect(titleFromRecord(record)).toContain("HONDA ACCORD");
    expect(descriptionFromRecord({ ...record, crash: true })).toContain("Incident flags: crash");
  });

  it("labels and filters records", () => {
    expect(labelsFromRecord(record)).toContain("make:honda");
    expect(labelsFromRecord(record)).toContain("component:engine");
    expect(matchesConfiguredFilters({ ...config, localQuery: "engine" }, record)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localQuery: "airbag" }, record)).toBe(false);
    expect(matchesFilters(config, record, { labels_all: ["nhtsa", "vehicle-safety"] })).toBe(true);
    expect(matchesFilters(config, record, { status: ["done"] })).toBe(false);
    expect(listLimit({ limit: 2 }, 20)).toBe(2);
    expect(listLimit({ limit: 500 }, 20)).toBe(20);
  });
});
