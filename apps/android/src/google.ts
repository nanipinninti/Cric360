import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from "@react-native-google-signin/google-signin";

const setUp = (webClientId: string) => GoogleSignin.configure({ webClientId });

// Asks with Google's own window. Null means the person closed it.
export async function askGoogle(client: string): Promise<string | null> {
  try {
    setUp(client);
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const answer = await GoogleSignin.signIn();
    if (!isSuccessResponse(answer)) return null;
    if (answer.data.idToken) return answer.data.idToken;
  } catch (error) {
    const code = isErrorWithCode(error) ? String(error.code) : "";
    if (code === statusCodes.IN_PROGRESS) return null;
    if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE)
      throw new Error("Google Play services are missing or need an update.");
    // Google does not know this package name with this signing key.
    if (code === "10" || code === "DEVELOPER_ERROR")
      throw new Error("Google Sign-In is not set up for this app yet.");
    if (code === "7" || code === "NETWORK_ERROR")
      throw new Error("Can't reach Google. Check your connection.");
  }
  throw new Error("Google could not sign you in. Try again.");
}

// The account chosen earlier, without asking again. Null when there is none.
export async function sameGoogle(client: string): Promise<string | null> {
  setUp(client);
  const answer = await GoogleSignin.signInSilently();
  return answer.type === "success" ? answer.data.idToken : null;
}
export const leaveGoogle = () =>
  GoogleSignin.signOut().then(
    () => {},
    () => {},
  );
