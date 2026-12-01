import { Suspense } from "react";
import { AuthRouteFallback } from "@/components/AuthRouteFallback";
import ForgotPasswordForm from "./ForgotPasswordForm";

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<AuthRouteFallback />}>
      <ForgotPasswordForm />
    </Suspense>
  );
}
