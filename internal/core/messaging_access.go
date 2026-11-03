package core

// Basic messaging belongs to authenticated, unrestricted accounts. Individual
// conversations still enforce membership and verified guardian bindings.
func MessagingAvailable(a Actor) bool {
	return a.ID != "" && !a.Restricted && (a.Portal == "staff" || a.Portal == "guardian")
}

func MessagingPermissionScope(scope string) string {
	switch scope {
	case "doctor/chat":
		return "doctor/clinical"
	case "reception/chat":
		return "reception/reception"
	default:
		return scope
	}
}

func IsMessagingScope(scope string) bool { return MessagingPermissionScope(scope) != scope }

// Only ordinary conversation files qualify; mixed clinical/result targets do not.
// Scope checks resolve the thread's actual optional patient anchor separately.
func PureThreadAttachment(patient, record, order, thread, external string) bool {
	return thread != "" && record == "" && order == "" && external == ""
}
