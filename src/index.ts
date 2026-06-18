import "dotenv/config";
import { SiiauClient } from "./siiau.client";

async function main() {
  const code = process.env.SIIAU_CODE;
  const password = process.env.SIIAU_PASSWORD;

  if (!code || !password) {
    throw new Error("Faltan SIIAU_CODE o SIIAU_PASSWORD en .env");
  }

  const siiau = new SiiauClient(code, password);

  const context = await siiau.start();

  console.log("Sesión SIIAU detectada correctamente");
  console.log({
    pidm: context.pidm,
    careers: context.careers,
  });

  /*
  for (const career of context.careers) {
    console.log(`\nConsultando Kardex de ${career.label}...`);

    const kardex = await siiau.getKardex(context.pidm, career);

    console.log(`Materias encontradas: ${kardex.rows.length}`);

    console.dir(kardex, {
      depth: null,
      maxArrayLength: null,
    });
  }
  */

  const ingreso = await siiau.getIngreso(context.pidm);

  console.log("\nDatos de ingreso:");
  console.dir(ingreso, {
    depth: null,
    maxArrayLength: null,
  });
}

main().catch((error) => {
  console.error("Error en cliente SIIAU:");

  if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error(error);
  }

  process.exit(1);
});