import { FUNCTION, type JobFunction } from "@/lib/labels";

export const FunctionChecks = ({ chosen = [] }: { chosen?: JobFunction[] }) => (
  <fieldset className="fieldset">
    <legend>الوظائف (ممكن أكتر من واحدة)</legend>
    <div className="checks">
      {(Object.entries(FUNCTION) as [JobFunction, string][]).map(([key, label]) => (
        <label key={key}>
          <input type="checkbox" name="functions" value={key} defaultChecked={chosen.includes(key)} />
          {label}
        </label>
      ))}
    </div>
  </fieldset>
);
