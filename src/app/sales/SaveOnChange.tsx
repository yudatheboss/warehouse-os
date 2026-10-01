"use client";

/**
 * A field on the report page that saves as soon as it changes, so picking a
 * product (or pods per sale) does not depend on finding the Save button.
 */
export function SaveOnChange(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

export function SaveOnChangeNumber(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      type="number"
      inputMode="numeric"
      onChange={(e) => {
        const n = Number(e.currentTarget.value);
        if (Number.isInteger(n) && n >= 1) e.currentTarget.dataset.dirty = "1";
      }}
      onBlur={(e) => {
        if (e.currentTarget.dataset.dirty) e.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
