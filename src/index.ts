export function greet(name: string = "wereld"): string {
  return `Hallo, ${name}!`;
}

const isMain = process.argv[1] === new URL(import.meta.url).pathname;

if (isMain) {
  console.log(greet());
}
