/** The name and description keys of a command, subcommand or option. */
export function commandKeys(name: string) {
  return [`commands/names:${name}`, `commands/descriptions:${name}`] as const
}
