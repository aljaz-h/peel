declare module 'd3-scale' {
  export function scaleBand<Domain extends { toString(): string } = string>(): {
    padding(p: number): any;
    paddingInner(p: number): any;
    paddingOuter(p: number): any;
    domain(d?: readonly Domain[]): any;
    range(r?: readonly [number, number]): any;
  };
}
