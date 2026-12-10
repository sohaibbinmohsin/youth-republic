-- Migration 0034: Track volunteer opt-in for in-person (physical) verification.
alter table volunteers
  add column if not exists physical_verification_requested boolean not null default false;
