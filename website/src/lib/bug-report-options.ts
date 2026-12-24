export const WINDOWS_VERSION_OPTIONS = [
  "Windows 11 (24H2 / 23H2)",
  "Windows 11 (22H2 or older)",
  "Windows 10 (64-bit)",
  "macOS 15 Sequoia (Apple Silicon / Intel)",
  "macOS 14 Sonoma",
  "macOS 13 Ventura or older",
  "Other / Not sure",
] as const;

export type WindowsVersionOption = (typeof WINDOWS_VERSION_OPTIONS)[number];

export interface BugReportFieldValues {
  summary: string;
  appVersion: string;
  windowsVersion: string;
  description: string;
  errorText: string;
}

export type BugReportFieldErrors = Partial<
  Record<keyof BugReportFieldValues, string>
>;

export const APP_VERSION_PATTERN = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,16})?$/;

const REPEATED_CHAR_RUN = /(.)\1{5,}/u;
const REPEATED_CHUNK_RUN = /(.{2,12})\1{3,}/u;

function isUrlOrPathToken(token: string): boolean {
  return (
    token.startsWith("http://") ||
    token.startsWith("https://") ||
    token.includes("\\") ||
    token.includes("/")
  );
}

function hasOversizedPlainToken(text: string, maxTokenLen: number): boolean {
  const tokens = text.split(/\s+/).filter(Boolean);
  return tokens.some(
    (token) => !isUrlOrPathToken(token) && token.length > maxTokenLen,
  );
}

export function looksLikeGibberish(
  text: string,
  options: { minUniqueLetters: number; minWords: number; maxTokenLen: number },
): boolean {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length < options.minWords) {
    return true;
  }

  if (hasOversizedPlainToken(text, options.maxTokenLen)) {
    return true;
  }

  if (REPEATED_CHAR_RUN.test(text)) {
    return true;
  }

  const letters = text.toLowerCase().match(/\p{L}/gu) ?? [];
  if (letters.length < 4) {
    return true;
  }

  const uniqueLetters = new Set(letters).size;
  if (letters.length >= 12 && uniqueLetters < options.minUniqueLetters) {
    return true;
  }

  const lettersOnly = letters.join("");
  if (REPEATED_CHUNK_RUN.test(lettersOnly)) {
    return true;
  }

  if (letters.length >= 25) {
    const counts = new Map<string, number>();
    for (const ch of letters) {
      counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
    const topThreeTotal = [...counts.values()]
      .sort((a, b) => b - a)
      .slice(0, 3)
      .reduce((sum, count) => sum + count, 0);
    if (topThreeTotal / letters.length > 0.68) {
      return true;
    }
  }

  if (tokens.length >= 12) {
    const uniqueWords = new Set(tokens.map((t) => t.toLowerCase())).size;
    if (uniqueWords / tokens.length < 0.25) {
      return true;
    }
  }

  return false;
}

export function validateBugReportFields(
  values: BugReportFieldValues,
): BugReportFieldErrors {
  const fieldErrors: BugReportFieldErrors = {};

  if (values.summary.length < 6 || values.summary.length > 120) {
    fieldErrors.summary = "Enter a short summary between 6 and 120 characters.";
  } else if (
    looksLikeGibberish(values.summary, {
      minUniqueLetters: 5,
      minWords: 2,
      maxTokenLen: 35,
    })
  ) {
    fieldErrors.summary =
      "Enter a clear, readable summary (at least 2 words describing the issue).";
  }

  if (!APP_VERSION_PATTERN.test(values.appVersion)) {
    fieldErrors.appVersion = "Enter a valid PhierDL version (e.g. v1.0.0).";
  }

  if (
    !(WINDOWS_VERSION_OPTIONS as readonly string[]).includes(
      values.windowsVersion,
    )
  ) {
    fieldErrors.windowsVersion = "Select one of the listed operating systems.";
  }

  if (values.description.length < 15 || values.description.length > 3000) {
    fieldErrors.description =
      "Describe what happened in 15 to 3,000 characters.";
  } else if (
    values.description.toLowerCase() === values.summary.toLowerCase()
  ) {
    fieldErrors.description =
      "Please add more detail instead of repeating the summary.";
  } else if (
    looksLikeGibberish(values.description, {
      minUniqueLetters: 8,
      minWords: 4,
      maxTokenLen: 40,
    })
  ) {
    fieldErrors.description =
      "Please write a clear description (at least 4 words explaining what happened).";
  }

  if (values.errorText.length > 4000) {
    fieldErrors.errorText = "Error output must be 4,000 characters or fewer.";
  }

  return fieldErrors;
}
