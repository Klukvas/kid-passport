import { Redirect } from 'expo-router';

/** Unknown and no longer reachable addresses lead to the start, which depends on the session. */
export default function NotFoundScreen() {
  return <Redirect href="/" />;
}
