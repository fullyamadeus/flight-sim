/** Unit conversions. Internal units are SI; these exist only for data input and display. */
export const DEG = Math.PI / 180;
export const KT = 1852 / 3600; // m/s per knot (exact: 1 NM = 1852 m)
export const KMH = 1 / 3.6; // m/s per km/h
export const FT = 0.3048; // m per foot (exact)
export const FPM = FT / 60; // m/s per ft/min
export const G0 = 9.80665; // m/s², standard gravity (ISA)
/** 1 kgf/cm² in pascals (Soviet gauges read kgf/cm²). */
export const KGFCM2 = 98066.5;
/** 0 °C in kelvin. */
export const C0 = 273.15;
