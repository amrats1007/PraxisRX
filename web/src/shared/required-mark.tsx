/** Keep the visual required indicator separate from the accessible field name. */
export function RequiredMark({ required = true }: { required?: boolean }) {
  return required ? (
    <b className="required" aria-hidden="true">
      {" "}
      *
    </b>
  ) : null;
}
