import { Suspense } from "react";
import { AuthRouteFallback } from "@/components/AuthRouteFallback";
import ResetPasswordForm from "./ResetPasswordForm";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<AuthRouteFallback />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
