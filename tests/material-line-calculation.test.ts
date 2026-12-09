import { describe, expect, it } from "vitest";
import {
  calculateMaterialLine,
  calculateMaterialQuantity,
  calculateMeasuredMaterialLine,
} from "../src/services/material-line-calculation";

describe("material measurement calculation", () => {
  it("calculates slab volume exactly while rounding only the display", () => {
    expect(calculateMaterialQuantity({
      kind: "volume",
      length: { value: "40", unit: "ft" },
      width: { value: "20", unit: "ft" },
      thickness: { value: "6", unit: "in" },
    })).toEqual({ unit: "CY", numerator: BigInt(400), denominator: BigInt(27), display: "14.8148" });
  });

  it("converts pounds to short tons without inferring material weight", () => {
    expect(calculateMaterialQuantity({
      kind: "weight", weight: { value: "4000", unit: "lb" },
    })).toEqual({ unit: "ST", numerator: BigInt(2), denominator: BigInt(1), display: "2" });
  });

  it("calculates weight from a supplied compatible weight per unit", () => {
    const input = {
      kind: "weightFromQuantity" as const,
      quantity: { value: "320", unit: "SF" as const },
      weightPerUnit: { value: "2.5", unit: "lb" as const, perUnit: "SF" as const },
    };
    expect(calculateMaterialQuantity(input)).toEqual({
      unit: "ST", numerator: BigInt(2), denominator: BigInt(5), display: "0.4",
    });
    expect(() => calculateMaterialQuantity({
      ...input, weightPerUnit: { ...input.weightPerUnit, perUnit: "CY" },
    })).toThrow();
    expect(() => calculateMaterialQuantity({
      ...input, quantity: { value: "1.5", unit: "EA" },
      weightPerUnit: { ...input.weightPerUnit, perUnit: "EA" },
    })).toThrow();
  });

  it("converts inches to feet before calculating area and length", () => {
    expect(calculateMaterialQuantity({
      kind: "area", length: { value: "120", unit: "in" }, width: { value: "2", unit: "ft" },
    })).toEqual({ unit: "SF", numerator: BigInt(20), denominator: BigInt(1), display: "20" });
    expect(calculateMaterialQuantity({
      kind: "length", length: { value: "6", unit: "in" },
    })).toEqual({ unit: "LF", numerator: BigInt(1), denominator: BigInt(2), display: "0.5" });
  });

  it("rejects missing or nonpositive dimensions", () => {
    expect(() => calculateMaterialQuantity({
      kind: "area", length: { value: "0", unit: "ft" }, width: { value: "20", unit: "ft" },
    })).toThrow();
  });

  it("prices measured quantities using exact fractions instead of rounded display values", () => {
    const measurement = calculateMaterialQuantity({
      kind: "volume",
      length: { value: "40", unit: "ft" },
      width: { value: "20", unit: "ft" },
      thickness: { value: "6", unit: "in" },
    });
    expect(calculateMeasuredMaterialLine({
      measurement,
      sale: { kind: "divisible", unit: "CY" },
      unitPriceUsd: "100000",
    }).lineTotalCents).toBe(BigInt(148148148));
    const packaged = calculateMeasuredMaterialLine({
      measurement,
      wastePercent: "10",
      sale: { kind: "package", unit: "CY", coverage: "5" },
      unitPriceUsd: "25.49",
    });
    expect(packaged.saleQuantity).toEqual({ numerator: BigInt(4), denominator: BigInt(1) });
    expect(packaged.lineTotalCents).toBe(BigInt(10196));
    expect(() => calculateMeasuredMaterialLine({
      measurement: { ...measurement, display: "14" },
      sale: { kind: "divisible", unit: "CY" },
      unitPriceUsd: "1",
    })).toThrow("display does not match");
  });
});

describe("material line calculation", () => {
  it("applies supplied waste and rounds whole packages up before calculating cents", () => {
    expect(calculateMaterialLine({
      quantity: "320",
      unit: "SF",
      wastePercent: "10",
      sale: { kind: "package", unit: "SF", coverage: "20" },
      unitPriceUsd: "25.49",
    })).toEqual({ requiredQuantity: "352", saleQuantity: "18", lineTotalCents: BigInt(45882) });
  });

  it("uses decimal-safe half-up rounding for divisible sale quantities", () => {
    expect(calculateMaterialLine({
      quantity: "1.5", unit: "CY",
      sale: { kind: "divisible", unit: "CY" }, unitPriceUsd: "0.05",
    })).toEqual({ requiredQuantity: "1.5", saleQuantity: "1.5", lineTotalCents: BigInt(8) });
  });

  it("rejects missing, invalid, or incompatible inputs instead of guessing", () => {
    const input = {
      quantity: "1", unit: "SF" as const,
      sale: { kind: "package" as const, unit: "SF" as const, coverage: "20" },
      unitPriceUsd: "5",
    };
    expect(() => calculateMaterialLine({ ...input, quantity: "0" })).toThrow();
    expect(() => calculateMaterialLine({ ...input, wastePercent: "-1" })).toThrow();
    expect(() => calculateMaterialLine({ ...input, unitPriceUsd: "NaN" })).toThrow();
    expect(() => calculateMaterialLine({ ...input, sale: { ...input.sale, coverage: "0" } })).toThrow();
    expect(() => calculateMaterialLine({ ...input, sale: { ...input.sale, unit: "CY" } })).toThrow();
    expect(() => calculateMaterialLine({
      quantity: "1.5", unit: "EA", sale: { kind: "divisible", unit: "EA" }, unitPriceUsd: "5",
    })).toThrow();
    expect(() => calculateMaterialLine({
      quantity: "1", unit: "EA", wastePercent: "5",
      sale: { kind: "divisible", unit: "EA" }, unitPriceUsd: "5",
    })).toThrow();
  });
});
