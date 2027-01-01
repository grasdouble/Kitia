export function invalidArgument(message) {
  return Object.assign(new Error(message), { code: 'INVALID_ARGUMENT' });
}

// The only short options. Each works where the command has the long one.
const shortOptions = { '-y': 'yes' };

function parseValue(args, index, spec) {
  if (spec === 'flag') return [true, index];
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw invalidArgument(`${args[index]} requires a value`);
  return [value, index + 1];
}

function recordOption(options, name, spec, value) {
  if (spec === 'repeat') {
    (options[name] ??= []).push(value);
    return;
  }
  if (Object.hasOwn(options, name)) throw invalidArgument(`Duplicate option: --${name}`);
  options[name] = value;
}

export function parseOptions(args, spec) {
  const positionals = [];
  const options = Object.create(null);
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }
    const name = token.startsWith('--') ? token.slice(2) : shortOptions[token];
    if (name === undefined || !Object.hasOwn(spec, name)) throw invalidArgument(`Unknown option: ${token}`);
    const [value, end] = parseValue(args, index, spec[name]);
    recordOption(options, name, spec[name], value);
    index = end;
  }
  return { positionals, options };
}
