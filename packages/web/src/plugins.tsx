import type { Output } from "@prq/contract";
import { useState } from "react";
import { call, useCall } from "./api.ts";
import { Button, field, Label, Row, Section, Toggles } from "./ui.tsx";

type Field = {
  type?: string;
  title?: string;
  description?: string;
  secret?: boolean;
  enum?: unknown[];
  items?: Field;
  minimum?: number;
  maximum?: number;
};

type Plugin = Output<"plugins">[number];

const words = (key: string) => {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const choices = (item?: Field) => {
  if (item?.enum) return item.enum;
  const { minimum: low, maximum: high } = item ?? {};
  if (item?.type !== "integer" || low === undefined || high === undefined || high - low > 9) return undefined;
  return Array.from({ length: high - low + 1 }, (_, index) => low + index);
};

const json = (text: string) => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
};

function Text({
  label,
  value,
  type = "text",
  format = String,
  parse = String,
  empty = null,
  onSave,
}: {
  label: string;
  value: unknown;
  type?: string;
  format?: (value: unknown) => string;
  parse?: (text: string) => unknown;
  empty?: unknown;
  onSave: (value: unknown) => void;
}) {
  const shown = value === undefined ? "" : format(value);
  return (
    <input
      key={shown}
      type={type}
      defaultValue={shown}
      placeholder="Not set"
      aria-label={label}
      onBlur={(event) => event.target.value !== shown && onSave(event.target.value ? parse(event.target.value) : empty)}
      className={`${field} h-7 w-56`}
    />
  );
}

function Secret({ label, set, onSave }: { label: string; set: boolean; onSave: (value: unknown) => Promise<unknown> }) {
  return (
    <>
      <input
        type="password"
        autoComplete="off"
        placeholder={set ? "Set. Type to replace it" : "Not set"}
        aria-label={label}
        onBlur={async (event) => {
          const input = event.target;
          if (!input.value) return;
          await onSave(input.value);
          input.value = "";
        }}
        className={`${field} h-7 w-56`}
      />
      {set && (
        <Button variant="ghost" aria-label={`Clear ${label}`} onClick={() => onSave(null)}>
          Clear
        </Button>
      )}
    </>
  );
}

function Input({
  label,
  field: shape,
  value,
  set,
  onSave,
}: {
  label: string;
  field: Field;
  value: unknown;
  set: boolean;
  onSave: (value: unknown) => Promise<unknown>;
}) {
  const options = shape.type === "array" ? choices(shape.items) : undefined;
  if (shape.secret) return <Secret label={label} set={set} onSave={onSave} />;
  if (shape.type === "boolean") {
    return (
      <input
        type="checkbox"
        checked={value === true}
        aria-label={label}
        onChange={(event) => onSave(event.target.checked)}
        className="size-4 accent-primary"
      />
    );
  }
  if (shape.enum) {
    const index = shape.enum.indexOf(value);
    return (
      <select
        value={index}
        aria-label={label}
        onChange={(event) => onSave(shape.enum?.[Number(event.target.value)])}
        className={`${field} h-7 w-56 px-2`}
      >
        {index < 0 && <option value={-1}>Not set</option>}
        {shape.enum.map((option, at) => (
          <option key={String(option)} value={at}>
            {String(option)}
          </option>
        ))}
      </select>
    );
  }
  if (options) {
    return (
      <Toggles
        label={label}
        options={options}
        value={Array.isArray(value) ? value : []}
        onChange={(chosen) => onSave(chosen)}
      />
    );
  }
  if (shape.type === "array" && shape.items?.type === "string") {
    return (
      <Text
        label={label}
        value={value}
        format={(list) => (list as string[]).join(", ")}
        parse={(text) => text.split(",").flatMap((item) => item.trim() || [])}
        empty={[]}
        onSave={onSave}
      />
    );
  }
  if (shape.type === "string") return <Text label={label} value={value} onSave={onSave} />;
  if (shape.type === "integer" || shape.type === "number") {
    return <Text label={label} value={value} type="number" parse={Number} onSave={onSave} />;
  }
  return <Text label={label} value={value} format={(v) => JSON.stringify(v)} parse={json} onSave={onSave} />;
}

export function PluginSettings({ plugin, team }: { plugin: Plugin; team?: string }) {
  const forTeam = useCall("teamSettings", team ? { team, plugin: plugin.name } : null);
  const forMe = useCall("mySettings", team ? null : { plugin: plugin.name });
  const [error, setError] = useState<string>();
  const settings = team ? forTeam : forMe;
  if (settings.error) return <p className="text-destructive">{settings.error.message}</p>;
  if (!settings.data) return null;
  const { values, secrets } = settings.data;
  const save = (changes: Record<string, unknown>) =>
    (team
      ? call("updateTeamSettings", { team, plugin: plugin.name, settings: changes })
      : call("updateMySettings", { plugin: plugin.name, settings: changes })
    ).then(
      () => setError(undefined),
      (failure: Error) => setError(failure.message),
    );
  const schema = (team ? plugin.team : plugin.person) ?? {};
  const fields = Object.entries((schema.properties ?? {}) as Record<string, Field>);
  return (
    <Section
      title={plugin.title}
      description={
        team
          ? `${plugin.title}'s settings for ${team}. Any member can change them.`
          : `Your ${plugin.title} settings. They apply in all your teams.`
      }
      error={error}
    >
      {fields.map(([key, shape]) => {
        const label = shape.title ?? words(key);
        return (
          <Row key={key}>
            <Label title={label} hint={shape.description} />
            <Input
              label={label}
              field={shape}
              value={values[key]}
              set={secrets.includes(key)}
              onSave={(value) => save({ [key]: value })}
            />
          </Row>
        );
      })}
    </Section>
  );
}
