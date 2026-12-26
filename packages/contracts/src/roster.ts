// The names in one team, on the website and in the app.
export const rosterLimit = 15;
const same = (name: string) => name.trim().normalize().toLowerCase();
// What is wrong with each row, or an empty text.
export function rosterErrors(
  rows: { name: string; pasteError?: boolean }[],
  // Empty rows are fine and are left out.
  optional = false,
) {
  const seen = new Map<string, number>();
  return rows.map((row, index) => {
    const value = row.name.trim();
    if (row.pasteError || /\p{Cc}/u.test(value))
      return "Use one name without line breaks or control characters.";
    if (!value) return optional ? "" : "Enter a player name.";
    if (value.length > 50) return "Use 50 characters or fewer.";
    const key = same(value);
    if (seen.has(key)) return `Already listed as player ${seen.get(key)}.`;
    seen.set(key, index + 1);
    return "";
  });
}
// Why a name cannot be added to a team, or an empty text.
export const addProblem = (rows: { name: string }[], name: string) =>
  rows.some((row) => same(row.name) === same(name))
    ? name + " is already in this team."
    : rows.length >= rosterLimit && rows.every((row) => row.name.trim())
      ? "A team can have 15 players."
      : "";
