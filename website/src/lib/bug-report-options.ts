export const WINDOWS_VERSION_OPTIONS = [
  "Windows 11 (24H2 / 23H2)",
  "Windows 11 (22H2 or older)",
  "Windows 10 (64-bit)",
  "Other / Not sure",
] as const;

export type WindowsVersionOption = (typeof WINDOWS_VERSION_OPTIONS)[number];
