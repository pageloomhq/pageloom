// Exact decimal numbers on integers, so that money adds up (adr/0034). No floating point is used.
import { ExpressionError } from './error';

/** The most digits a number may have, and the most of them after the point. */
export const MAX_DIGITS = 100;
export const MAX_PLACES = 40;
/** Places kept by a division that does not end sooner. */
export const DIVISION_PLACES = 20;

const BOUND = 10n ** BigInt(MAX_DIGITS);
const tooLarge = () =>
  new ExpressionError('expr.limit', 'A number is too long or too small to keep exactly.');
const power = (places: number) => 10n ** BigInt(places);
const absolute = (value: bigint) => (value < 0n ? -value : value);

/** `units / divisor`, rounded to a whole number with halves away from zero. */
function rounded(units: bigint, divisor: bigint): bigint {
  const whole = units / divisor;
  if (absolute(units % divisor) * 2n < absolute(divisor)) return whole;
  return units < 0n === divisor < 0n ? whole + 1n : whole - 1n;
}

/** `units * 10 ** -places`. There is one form of each number: no zeros end the places. */
export class Decimal {
  private constructor(
    readonly units: bigint,
    readonly places: number,
  ) {}

  static of(units: bigint, places = 0): Decimal {
    let value = units;
    let scale = places;
    if (scale > MAX_PLACES) {
      value = rounded(value, power(scale - MAX_PLACES));
      scale = MAX_PLACES;
    }
    while (scale > 0 && value % 10n === 0n) {
      value /= 10n;
      scale--;
    }
    if (scale < 0) {
      value *= power(-scale);
      scale = 0;
    }
    if (absolute(value) >= BOUND) throw tooLarge();
    return new Decimal(value, scale);
  }

  /** Reads `-12.5`, `.5`, `5.` or `1.5e+3`. Undefined if the text is not a number. */
  static parse(text: string): Decimal | undefined {
    // Longer text cannot be a number within the limits, and is not worth reading.
    if (text.length > 2 * MAX_DIGITS) throw tooLarge();
    let at = text[0] === '-' ? 1 : 0;
    const digits = () => {
      const from = at;
      while ((text[at] ?? '') >= '0' && (text[at] ?? '') <= '9') at++;
      return text.slice(from, at);
    };
    const whole = digits();
    let fraction = '';
    if (text[at] === '.') {
      at++;
      fraction = digits();
    }
    if (whole === '' && fraction === '') return undefined;
    let exponent = 0;
    if (text[at] === 'e' || text[at] === 'E') {
      at++;
      const sign = text[at] === '-' ? -1 : 1;
      if (text[at] === '-' || text[at] === '+') at++;
      const written = digits();
      if (written === '') return undefined;
      if (Number(written) > 2 * MAX_DIGITS) throw tooLarge();
      exponent = sign * Number(written);
    }
    if (at !== text.length) return undefined;
    let units = BigInt(`${whole}${fraction}`);
    let places = fraction.length - exponent;
    // Only results of calculations are rounded: a number given must be kept as it is.
    for (; places > MAX_PLACES && units % 10n === 0n; places--) units /= 10n;
    if (places > MAX_PLACES) throw tooLarge();
    return Decimal.of(text[0] === '-' ? -units : units, places);
  }

  /** A number of the data, read as it is written shortest, which is what the sender wrote. */
  static fromNumber(value: number): Decimal {
    if (!Number.isFinite(value)) throw new ExpressionError('expr.type', 'A number is not finite.');
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
      throw new ExpressionError('expr.limit', 'A number is too large to have arrived exactly.');
    }
    return Decimal.parse(String(value)) as Decimal;
  }

  private aligned(other: Decimal): [bigint, bigint, number] {
    const places = Math.max(this.places, other.places);
    return [
      this.units * power(places - this.places),
      other.units * power(places - other.places),
      places,
    ];
  }

  add(other: Decimal): Decimal {
    const [a, b, places] = this.aligned(other);
    return Decimal.of(a + b, places);
  }

  negate(): Decimal {
    return Decimal.of(-this.units, this.places);
  }

  subtract(other: Decimal): Decimal {
    return this.add(other.negate());
  }

  multiply(other: Decimal): Decimal {
    return Decimal.of(this.units * other.units, this.places + other.places);
  }

  divide(other: Decimal): Decimal {
    if (other.units === 0n) throw new ExpressionError('expr.divide_by_zero');
    const shift = DIVISION_PLACES + other.places - this.places;
    const over = shift >= 0 ? this.units * power(shift) : this.units;
    const under = shift >= 0 ? other.units : other.units * power(-shift);
    return Decimal.of(rounded(over, under), DIVISION_PLACES);
  }

  /** What is left after dividing a whole number of times; it has the sign of this number. */
  remainder(other: Decimal): Decimal {
    if (other.units === 0n) throw new ExpressionError('expr.divide_by_zero');
    const [a, b, places] = this.aligned(other);
    return Decimal.of(a % b, places);
  }

  /** Rounded to `places` after the point, halves away from zero. */
  round(places: number): Decimal {
    if (places >= this.places) return this;
    return Decimal.of(rounded(this.units, power(this.places - places)), places);
  }

  floor(): Decimal {
    const divisor = power(this.places);
    const whole = this.units / divisor;
    return Decimal.of(this.units % divisor < 0n ? whole - 1n : whole);
  }

  ceil(): Decimal {
    return this.negate().floor().negate();
  }

  abs(): Decimal {
    return this.units < 0n ? this.negate() : this;
  }

  compare(other: Decimal): -1 | 0 | 1 {
    const [a, b] = this.aligned(other);
    return a < b ? -1 : a > b ? 1 : 0;
  }

  /** In plain notation, never with an exponent. */
  toString(): string {
    const digits = String(absolute(this.units)).padStart(this.places + 1, '0');
    const point = digits.length - this.places;
    const sign = this.units < 0n ? '-' : '';
    const fraction = this.places > 0 ? `.${digits.slice(point)}` : '';
    return `${sign}${digits.slice(0, point)}${fraction}`;
  }
}
