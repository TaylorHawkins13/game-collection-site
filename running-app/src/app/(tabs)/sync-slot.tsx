// The Sync tab is a button (see _layout.tsx) that opens the /sync screen; this route only holds the slot.
import { Redirect } from 'expo-router';

export default function SyncTab() {
  return <Redirect href="/" />;
}
