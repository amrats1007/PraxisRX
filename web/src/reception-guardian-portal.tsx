import { useEffect, useState } from "react";
import type { Row } from "./api";
import { hasOperation, resourceAccess } from "./permissions";
import { Card, Empty, State, useApp, useResource } from "./ui";
import {
  ChildRequestReview,
  GuardianCredentialRecovery,
  ProvisionGuardian,
  VerifyBinding,
} from "./operations";
import "./reception-guardian-portal.css";

export function ReceptionGuardianPortal() {
  const { actor, lang, receptionAccessPending } = useApp();
  const ar = lang === "ar";
  const allowed = resourceAccess(actor, "guardians.manage");
  const canCreate = hasOperation(actor, "guardians.create");
  const canRecover = hasOperation(actor, "guardians.manage");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const guardians = useResource<Row[]>(
    allowed && !receptionAccessPending
      ? "/staff/guardians?limit=25&search=" + encodeURIComponent(query)
      : null,
  );
  if (!allowed) return null;
  const rows = guardians.data || [];
  return (
    <section
      className="reception-guardian-portal"
      aria-label={ar ? "بوابة ولي الأمر" : "Guardian portal"}
    >
      <Card title={ar ? "البحث عن ولي أمر" : "Search guardians"}>
        <label className="field">
          <span>{ar ? "البحث عن ولي أمر" : "Search guardians"}</span>
          <input
            type="search"
            value={search}
            aria-label={ar ? "البحث عن ولي أمر" : "Search guardians"}
            placeholder={
              ar ? "الاسم أو الهاتف أو اسم المستخدم" : "Name, phone or username"
            }
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <State
          resource={guardians}
          moreLabel={ar ? "تحميل أولياء أمور إضافيين" : "More guardians"}
        >
          {rows.length === 0 && <Empty context="guardianDirectoryMatches" />}
          {rows.length > 0 && (
            <p className="muted">
              {ar
                ? "اختر ولي الأمر من نتائج البحث في إجراء الربط أو استعادة الدخول أدناه."
                : "Choose a guardian from these search results in the linking or recovery form below."}
            </p>
          )}
        </State>
      </Card>
      <div className="reception-guardian-portal-grid">
        <div className="reception-guardian-portal-stack">
          <section data-portal-section="bindings">
            <Card
              title={
                ar
                  ? "ربط ولي الأمر بعد التحقق الحضوري"
                  : "Link guardian after in-person verification"
              }
            >
              <p className="callout">
                {ar
                  ? "يتطلب الربط حضور الطفل فعليًا ومراجعة هوية ولي الأمر وصلة القرابة في العيادة."
                  : "Linking requires the child's actual attendance and in-person review of guardian identity and relationship."}
              </p>
              {canCreate ? (
                <VerifyBinding guardians={rows} />
              ) : (
                <p className="muted">
                  {ar
                    ? "لا تتوفر صلاحية ربط ولي الأمر لهذا الحساب."
                    : "This account cannot create guardian links."}
                </p>
              )}
            </Card>
          </section>
          <section data-portal-section="requests">
            <ChildRequestReview />
          </section>
        </div>
        <div className="reception-guardian-portal-stack">
          {canRecover && (
            <section data-portal-section="recovery">
              <GuardianCredentialRecovery guardians={rows} />
            </section>
          )}
          {canCreate && (
            <section data-portal-section="create">
              <ProvisionGuardian />
            </section>
          )}
        </div>
      </div>
    </section>
  );
}
