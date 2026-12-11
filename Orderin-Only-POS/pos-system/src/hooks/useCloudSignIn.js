import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { cloudAuthState, onCloudAuthChange, needsCloudSignIn } from "../lib/syncGate";
import { serverAuthMode } from "../lib/cloudAuth";

/** { staff: {ready, ok}, needsSignIn }: the till is logged in locally but not to the cloud. */
export function useCloudSignIn() {
  const { user, ready } = useAuth();
  const [staff, setStaff] = useState(cloudAuthState());
  useEffect(() => {
    setStaff(cloudAuthState());
    return onCloudAuthChange(setStaff);
  }, []);
  const needsSignIn = needsCloudSignIn({
    localUser: ready && user, serverAuth: serverAuthMode(), authReady: staff.ready, staffOk: staff.ok,
  });
  return { staff, needsSignIn };
}
