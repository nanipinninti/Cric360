// The same portable wire definitions drive browser types and the Android handoff.
import { stringify } from "yaml";
import { writeFile, readFile } from "node:fs/promises";
import openapiTS, { astToString } from "openapi-typescript";
const str = { type: "string" },
  bool = { type: "boolean" },
  id = { ...str, format: "uuid" };
const ref = (name) => ({ $ref: "#/components/schemas/" + name });
const list = (items) => ({ type: "array", items });
const nullable = (s) => ({ anyOf: [s, { type: "null" }] });
const obj = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});
const choice = (...values) => ({ ...str, enum: values });
const user = { id, name: str, email: str, admin: bool, active: bool };
const photo = { name: str, photoPublic: bool, photoUrl: nullable(str) };
const player = {
  ...photo,
  nickname: str,
  location: str,
  batting: str,
  bowling: str,
  playingRole: str,
  jersey: str,
  visible: bool,
};

const role = {
  eventId: id,
  role: choice("organizer", "owner", "captain", "auctioneer", "scorer"),
};
const schemas = {
  User: obj(user),
  Session: obj({
    user: nullable(ref("User")),
    googleClientId: nullable(str),
    demo: bool,
    csrf: str,
  }),
  Role: obj(role),
  Tournament: obj({ id, name: str }),
  Photo: obj(photo),
  Profile: obj({ ...player, dob: str }),
  PublicProfile: obj(player),
  Guest: obj({ id, ...photo }),
  Application: obj({
    id,
    userId: id,
    name: str,
    reason: str,
    status: choice("pending", "approved", "rejected"),
    note: str,
  }),
  Me: obj({
    profile: nullable(ref("Profile")),
    application: nullable(ref("Application")),
    roles: list(ref("Role")),
    events: list(ref("Tournament")),
  }),
  Admin: obj({
    users: list(obj({ ...user, roles: list(ref("Role")) })),
    applications: list(ref("Application")),
    events: list(ref("Tournament")),
    audit: list(obj({ action: str, createdAt: str, actor: id })),
  }),
};
const json = (schema) => ({ "application/json": { schema } });
const paths = {};
function route(method, path, result = obj({ ok: bool }), body) {
  const parameters = Array.from(path.matchAll(/\{(\w+)\}/g), (m) => ({
    in: "path",
    name: m[1],
    required: true,
    schema: id,
  }));
  if (method !== "get")
    parameters.push({
      in: "header",
      name: "X-CSRF-Token",
      required: true,
      schema: str,
    });
  if (method === "post" && path.endsWith("/guests"))
    parameters.push({
      in: "header",
      name: "Idempotency-Key",
      schema: { ...str, maxLength: 128 },
    });
  const upload = { ...str, format: "binary" };
  const operation = {
    parameters,
    responses: {
      200: {
        description: "Success",
        content:
          result === "image"
            ? { "image/webp": { schema: upload } }
            : json(result),
      },
      default: { description: "Error", content: json(obj({ error: str })) },
    },
  };
  if (body)
    operation.requestBody = {
      required: true,
      content:
        body === "file"
          ? { "multipart/form-data": { schema: obj({ photo: upload }) } }
          : json(body),
    };
  (paths[path] ??= {})[method] = operation;
}
route("get", "/session", ref("Session"));
route(
  "post",
  "/auth/google",
  obj({ user: ref("User") }),
  obj({ credential: str }),
);
route(
  "post",
  "/auth/demo",
  obj({ user: ref("User") }),
  obj({ identity: choice("organizer", "player", "admin", "other") }),
);
route("post", "/logout");
route("get", "/me", ref("Me"));
route("put", "/profile", undefined, obj({ ...player, dob: str }));
route("get", "/players/{id}", ref("PublicProfile"));
route("post", "/applications", obj({ id }), obj({ reason: str }));
route("get", "/admin", ref("Admin"));
route(
  "post",
  "/admin/applications/{id}",
  undefined,
  obj({ status: choice("approved", "rejected"), note: str, eventId: str }),
);
route("put", "/admin/users/{id}", undefined, {
  oneOf: [obj({ active: bool }), obj({ ...role, grant: bool })],
});
const guests = "/events/{eventId}/guests";
route("get", guests, list(ref("Guest")));
route("post", guests, ref("Guest"), obj({ name: str }));
route("patch", guests + "/{id}", ref("Guest"), obj(photo));
for (const path of ["/profile/photo", guests + "/{id}/photo"]) {
  for (const method of ["post", "delete"])
    route(
      method,
      path,
      obj({ photoUrl: nullable(str) }),
      method === "post" ? "file" : undefined,
    );
}
route("get", "/photos/{id}", "image");
const spec = {
  openapi: "3.1.0",
  info: { title: "Cric360 local API", version: "1.0.0" },
  servers: [{ url: "/v1" }],
  paths,
  components: { schemas },
};
for (const [file, content] of [
  ["openapi.yaml", stringify(spec, { aliasDuplicateObjects: false })],
  ["src/index.ts", astToString(await openapiTS(spec))],
]) {
  const url = new URL(file, import.meta.url);
  if (process.argv.includes("--check")) {
    if ((await readFile(url, "utf8")) !== content)
      throw Error("Regenerate " + file);
  } else await writeFile(url, content);
}
