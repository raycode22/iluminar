import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

export async function readLine(prompt: string): Promise<string> {
  const prompts = createInterface({ input: stdin, output: stdout });
  try {
    return await prompts.question(prompt);
  } finally {
    prompts.close();
  }
}

export function readHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Administrator setup requires an interactive terminal");
  }

  return new Promise((resolve, reject) => {
    let value = "";
    const previousRawMode = stdin.isRaw;
    stdout.write(prompt);
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();

    const onInputEnd = () => {
      finish(new Error("Administrator setup input closed"));
    };

    const finish = (error?: Error) => {
      stdin.removeListener("keypress", onKeypress);
      stdin.removeListener("end", onInputEnd);
      stdin.setRawMode(previousRawMode ?? false);
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };

    const onKeypress = (
      character: string,
      key: { name?: string; ctrl?: boolean },
    ) => {
      if (key.ctrl && key.name === "c") {
        finish(new Error("Administrator setup cancelled"));
      } else if (key.name === "return" || key.name === "enter") {
        finish();
      } else if (key.name === "backspace") {
        value = value.slice(0, -1);
      } else if (!key.ctrl && character) {
        value += character;
      }
    };

    stdin.on("keypress", onKeypress);
    stdin.once("end", onInputEnd);
  });
}

export async function readConfirmedPassword(): Promise<string> {
  const password = await readHidden("Password: ");
  const confirmation = await readHidden("Confirm password: ");
  if (password !== confirmation) {
    throw new Error("The password entries do not match");
  }
  return password;
}
