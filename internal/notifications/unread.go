package notifications

// Shared by the partial index and its reader. These events need full projection
// rather than the ordinary immutable command-scope authorization path.
const UnscopedUnreadPredicate = `event_action IN ('notification.policy.update','holiday.calendar.changed','data.close','data.open','workday_rollover','attachment.upload') OR event_action LIKE 'chat.%' OR CASE WHEN json_valid(application_scopes) THEN COALESCE(json_array_length(application_scopes),0)=0 ELSE 1 END`
