import { assertEquals } from "jsr:@std/assert";
import { identityVerificationBlock, isVerifiedVolunteer } from "./volunteerIdentity.ts";

Deno.test("rejected and pending volunteers are not identity-verified", () => {
  assertEquals(isVerifiedVolunteer("active"), true);
  assertEquals(isVerifiedVolunteer("pending_verification"), false);
  assertEquals(isVerifiedVolunteer("rejected"), false);
  assertEquals(isVerifiedVolunteer("inactive"), false);

  assertEquals(identityVerificationBlock("active"), null);
  assertEquals(identityVerificationBlock("pending_verification"), "volunteer_pending_verification");
  assertEquals(identityVerificationBlock("rejected"), "volunteer_pending_verification");
  assertEquals(identityVerificationBlock("inactive"), "volunteer_not_found");
});
