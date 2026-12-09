import { z } from "zod";

const units = z.enum(["CY", "SF", "ST", "LF", "EA"]);
const decimal = z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/);
const inputSchema = z.object({
  quantity: decimal,
  unit: units,
  wastePercent: decimal.optional(),
  sale: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("divisible"), unit: units }).strict(),
    z.object({ kind: z.literal("package"), unit: units, coverage: decimal }).strict(),
  ]),
  unitPriceUsd: decimal,
}).strict();
const dimension = z.object({ value: decimal, unit: z.enum(["ft", "in"]) }).strict();
const quantitySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("length"), length: dimension }).strict(),
  z.object({ kind: z.literal("area"), length: dimension, width: dimension }).strict(),
  z.object({ kind: z.literal("volume"), length: dimension, width: dimension, thickness: dimension }).strict(),
  z.object({ kind: z.literal("weight"), weight: z.object({
    value: decimal, unit: z.enum(["lb", "ST"]),
  }).strict() }).strict(),
  z.object({
    kind: z.literal("weightFromQuantity"),
    quantity: z.object({ value: decimal, unit: units }).strict(),
    weightPerUnit: z.object({ value: decimal, unit: z.enum(["lb", "ST"]), perUnit: units }).strict(),
  }).strict(),
]);
const measuredLineSchema = z.object({
  measurement: z.object({
    unit: units,
    numerator: z.bigint().positive(),
    denominator: z.bigint().positive(),
    display: decimal,
  }).strict(),
  wastePercent: decimal.optional(),
  sale: inputSchema.shape.sale,
  unitPriceUsd: decimal,
}).strict();

type Decimal = { value: bigint; scale: number };
type Ratio = { numerator: bigint; denominator: bigint };
const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);
const HUNDRED = BigInt(100);

function parseDecimal(input: string): Decimal {
  const [whole, fraction = ""] = input.split(".");
  return { value: BigInt(whole + fraction), scale: fraction.length };
}

function formatDecimal({ value, scale }: Decimal): string {
  if (scale === 0) return value.toString();
  const digits = value.toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

function positiveRatio(value: string) {
  const parsed = parseDecimal(value);
  if (parsed.value === ZERO) throw new Error("Measurements must be positive");
  return { numerator: parsed.value, denominator: TEN ** BigInt(parsed.scale) };
}

function inFeet(value: z.infer<typeof dimension>) {
  const ratio = positiveRatio(value.value);
  return { ...ratio, denominator: ratio.denominator * BigInt(value.unit === "in" ? 12 : 1) };
}

function displayRatio(ratio: Ratio): string {
  const scaled = ratio.numerator * BigInt(10_000);
  const rounded = (scaled * TWO + ratio.denominator) / (ratio.denominator * TWO);
  return formatDecimal({ value: rounded, scale: 4 });
}

export function calculateMaterialQuantity(value: z.input<typeof quantitySchema>) {
  const input = quantitySchema.parse(value);
  let ratio: { numerator: bigint; denominator: bigint };
  let unit: "LF" | "SF" | "CY" | "ST";
  if (input.kind === "weight") {
    ratio = positiveRatio(input.weight.value);
    if (input.weight.unit === "lb") ratio.denominator *= BigInt(2000);
    unit = "ST";
  } else if (input.kind === "weightFromQuantity") {
    if (input.quantity.unit !== input.weightPerUnit.perUnit) {
      throw new Error("Quantity and weight-per-unit units do not match");
    }
    const quantity = positiveRatio(input.quantity.value);
    if (input.quantity.unit === "EA" && quantity.numerator % quantity.denominator !== ZERO) {
      throw new Error("Item quantity must be whole");
    }
    const weight = positiveRatio(input.weightPerUnit.value);
    ratio = {
      numerator: quantity.numerator * weight.numerator,
      denominator: quantity.denominator * weight.denominator *
        BigInt(input.weightPerUnit.unit === "lb" ? 2000 : 1),
    };
    unit = "ST";
  } else {
    ratio = inFeet(input.length);
    unit = "LF";
    if (input.kind === "area" || input.kind === "volume") {
      const width = inFeet(input.width);
      ratio.numerator *= width.numerator;
      ratio.denominator *= width.denominator;
      unit = "SF";
    }
    if (input.kind === "volume") {
      const thickness = inFeet(input.thickness);
      ratio.numerator *= thickness.numerator;
      ratio.denominator *= thickness.denominator * BigInt(27);
      unit = "CY";
    }
  }
  let a = ratio.numerator;
  let b = ratio.denominator;
  while (b !== ZERO) [a, b] = [b, a % b];
  ratio.numerator /= a;
  ratio.denominator /= a;
  return { unit, ...ratio, display: displayRatio(ratio) };
}

function priceQuantity(
  quantity: Ratio,
  sale: z.infer<typeof inputSchema>["sale"],
  unitPriceUsd: string,
) {
  let saleQuantity = quantity;
  if (sale.kind === "package") {
    const coverage = positiveRatio(sale.coverage);
    if (sale.unit === "EA" && coverage.numerator % coverage.denominator !== ZERO) {
      throw new Error("Package item coverage must be whole");
    }
    const numerator = quantity.numerator * coverage.denominator;
    const denominator = quantity.denominator * coverage.numerator;
    saleQuantity = { numerator: (numerator + denominator - ONE) / denominator, denominator: ONE };
  }
  if (sale.unit === "EA" && saleQuantity.numerator % saleQuantity.denominator !== ZERO) {
    throw new Error("Item sale quantity must be whole");
  }
  const price = parseDecimal(unitPriceUsd);
  const denominator = saleQuantity.denominator * TEN ** BigInt(price.scale);
  const numerator = saleQuantity.numerator * price.value * HUNDRED;
  return {
    saleQuantity,
    lineTotalCents: (numerator * TWO + denominator) / (denominator * TWO),
  };
}

export function calculateMeasuredMaterialLine(value: z.input<typeof measuredLineSchema>) {
  const input = measuredLineSchema.parse(value);
  if (input.measurement.unit !== input.sale.unit) throw new Error("Material and sale units do not match");
  if (input.measurement.display !== displayRatio(input.measurement)) {
    throw new Error("Measurement display does not match its exact quantity");
  }
  if (input.measurement.unit === "EA" &&
      input.measurement.numerator % input.measurement.denominator !== ZERO) {
    throw new Error("Item quantity must be whole");
  }
  const waste = parseDecimal(input.wastePercent ?? "0");
  const scale = HUNDRED * TEN ** BigInt(waste.scale);
  const requiredQuantity = {
    numerator: input.measurement.numerator * (scale + waste.value),
    denominator: input.measurement.denominator * scale,
  };
  return {
    requiredQuantity,
    ...priceQuantity(requiredQuantity, input.sale, input.unitPriceUsd),
  };
}

export function calculateMaterialLine(value: z.input<typeof inputSchema>) {
  const input = inputSchema.parse(value);
  if (input.unit !== input.sale.unit) throw new Error("Material and sale units do not match");
  const quantity = parseDecimal(input.quantity);
  if (quantity.value === ZERO) throw new Error("Material quantity must be positive");
  if (input.unit === "EA" && quantity.value % TEN ** BigInt(quantity.scale) !== ZERO) {
    throw new Error("Item quantity must be whole");
  }
  const waste = parseDecimal(input.wastePercent ?? "0");
  const required = {
    value: quantity.value * (HUNDRED * TEN ** BigInt(waste.scale) + waste.value),
    scale: quantity.scale + waste.scale + 2,
  };
  const priced = priceQuantity(
    { numerator: required.value, denominator: TEN ** BigInt(required.scale) },
    input.sale,
    input.unitPriceUsd,
  );
  return {
    requiredQuantity: formatDecimal(required),
    saleQuantity: input.sale.kind === "package" ? priced.saleQuantity.numerator.toString() : formatDecimal(required),
    lineTotalCents: priced.lineTotalCents,
  };
}
