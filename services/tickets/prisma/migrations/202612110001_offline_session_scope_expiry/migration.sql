CREATE INDEX "OfflineSession_scope_expiry_idx"
ON "OfflineSession" ("organizationId", "eventId", "actorSubject", "expiresAt");
