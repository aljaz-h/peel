declare module 'd3-scale' {
  export interface ScaleBand<Domain extends { toString(): string } = string> {
    (x: Domain): number | undefined;
    padding(p: number): this;
    paddingInner(p: number): this;
    paddingOuter(p: number): this;
    domain(): Domain[];
    domain(d: readonly Domain[]): this;
    range(): [number, number];
    range(r: readonly [number, number]): this;
    bandwidth(): number;
    copy(): this;
  }

  export function scaleBand<Domain extends { toString(): string } = string>(): ScaleBand<Domain>;
}
