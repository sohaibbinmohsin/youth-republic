"use client";

import { createContext, useContext, useEffect } from "react";

const PasswordResetLockContext = createContext<(locked: boolean) => void>(() => {});

export function PasswordResetLockProvider({
  setLocked,
  children,
}: {
  setLocked: (locked: boolean) => void;
  children: React.ReactNode;
}) {
  return <PasswordResetLockContext.Provider value={setLocked}>{children}</PasswordResetLockContext.Provider>;
}

/** While a password reset form is on screen, the shell hides account navigation. */
export function usePasswordResetLock(locked: boolean) {
  const setLocked = useContext(PasswordResetLockContext);
  useEffect(() => {
    setLocked(locked);
    return () => setLocked(false);
  }, [locked, setLocked]);
}
