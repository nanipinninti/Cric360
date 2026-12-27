import AsyncStorage from "@react-native-async-storage/async-storage";

// Copies of answers on this phone. The number changes when copies from an
// older app no longer fit.
export const prefix = "read1:";
// Matches this phone scores. What was not sent yet is kept until it is.
export const journalPrefix = "score1:";

// A damaged copy would break its page every time. Takes away what this page
// may have read, never a match being scored.
export async function dropCopies(path: string) {
  const id = /[\w-]{36}/.exec(path)?.[0];
  // The account comes first in a key. Copies of single matches and tournaments
  // are not what a list was reading.
  const mine = (key: string) =>
    id ? key.includes(id) : !/[\w-]{36}/.test(key.slice(key.indexOf("/")));
  const keys = await AsyncStorage.getAllKeys().catch(() => []);
  await AsyncStorage.multiRemove(
    keys.filter((k) => k.startsWith(prefix) && mine(k)),
  ).catch(() => {});
}
