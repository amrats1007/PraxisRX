package core

// LegacyMessagingPermissions admit accounts that predate managed application
// levels to the shared guardian inbox: any staff account that works with
// patients or their families. Managed accounts use the messages application.
const LegacyMessagingPermissions = "patients.read|patients.register|guardians.manage|clinical.read|clinical.write|appointments.manage"

// MessagingLevel is the staff account's level in the guardian messages
// application: 1 reads the inbox, 2 and above sends replies.
func MessagingLevel(a Actor) int {
	if a.Portal != "staff" || a.Restricted {
		return 0
	}
	if a.ApplicationLevels != nil {
		return ApplicationLevel(a, "messages")
	}
	if a.Can("messages.send") || CanAny(a, ReadPermissionEntry(LegacyMessagingPermissions)) {
		return 2
	}
	if a.Can("messages.read") {
		return 1
	}
	return 0
}
