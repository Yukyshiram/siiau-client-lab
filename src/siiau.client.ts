import axios, { AxiosInstance } from "axios";
import * as cheerio from "cheerio";
import { CookieJar } from "tough-cookie";
import { wrapper } from "axios-cookiejar-support";
import iconv from "iconv-lite";
import {
  SiiauAdmissionRecord,
  SiiauCareer,
  SiiauIngreso,
  SiiauIngresoCareer,
  SiiauKardex,
  SiiauKardexRow,
  SiiauSessionContext,
} from "./siiau.types";

const PORTAL_BASE = "https://mw.siiau.udg.mx";
const ESCOLAR_BASE = "https://siiauescolar.siiau.udg.mx";

export class SiiauClient {
  private http: AxiosInstance;
  private code: string;
  private password: string;

  constructor(code: string, password: string) {
    this.code = code;
    this.password = password;

    const jar = new CookieJar();

    this.http = wrapper(
      axios.create({
        jar,
        withCredentials: true,
        maxRedirects: 5,
        validateStatus: (status) => status >= 200 && status < 400,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
        },
      })
    );
  }

  async start(): Promise<SiiauSessionContext> {
    await this.loginPortal();
    const profileHtml = await this.getPortalProfile();
    await this.openEscolarModule(profileHtml);

    await this.openEscolarEntry();
    const startHtml = await this.openStartForm();

    const pidm = await this.validateEscolarAccess(startHtml);

    const careers = await this.getCareersFromMenu(pidm);

    return {
      code: this.code,
      pidm,
      careers,
    };
  }

  async getKardex(
    pidm: string,
    career: SiiauCareer
  ): Promise<SiiauKardex> {
    const url =
      `${ESCOLAR_BASE}/wal/sgphist.kardex` +
      `?pidmp=${encodeURIComponent(pidm)}` +
      `&majrp=${encodeURIComponent(career.code)}` +
      `&cicloap=${encodeURIComponent(career.admissionCycle)}`;

    const response = await this.http.get(url, {
      responseType: "arraybuffer",
      headers: {
        Referer: `${ESCOLAR_BASE}/wus/gupprincipal.FrameMenu`,
      },
    });

    const html = iconv.decode(
      Buffer.from(response.data),
      "latin1"
    );

    const rows = this.parseKardex(html);

    return {
      career,
      rows,
    };
  }

  async getIngreso(pidm: string): Promise<SiiauIngreso> {
    const url =
      `${ESCOLAR_BASE}/wal/sgpinfo.ingreso` +
      `?pidmp=${encodeURIComponent(pidm)}`;

    const response = await this.http.get(url, {
      responseType: "arraybuffer",
      headers: {
        Referer: `${ESCOLAR_BASE}/wus/gupprincipal.FrameMenu`,
      },
    });

    const html = iconv.decode(
      Buffer.from(response.data),
      "latin1"
    );

    return this.parseIngreso(html);
  }

  private async loginPortal(): Promise<void> {
    const loginUrl = `${PORTAL_BASE}/Portal/login.xhtml`;

    const loginPage = await this.http.get(loginUrl);
    const viewState = this.extractViewState(loginPage.data);

    const payload = new URLSearchParams();

    payload.set("loginForm", "loginForm");
    payload.set("loginForm:codigo", this.code);
    payload.set("loginForm:password", this.password);
    payload.set("loginForm:j_idt40", "");
    payload.set("javax.faces.ViewState", viewState);

    const response = await this.http.post(loginUrl, payload.toString(), {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: PORTAL_BASE,
        Referer: loginUrl,
      },
    });

    const finalUrl = response.request?.res?.responseUrl ?? "";

    if (!finalUrl.includes("perfil.xhtml")) {
      throw new Error(
        `No se pudo confirmar login. URL final recibida: ${finalUrl}`
      );
    }
  }

  private async getPortalProfile(): Promise<string> {
    const response = await this.http.get(`${PORTAL_BASE}/Portal/perfil.xhtml`);
    return response.data;
  }

  private async openEscolarModule(profileHtml: string): Promise<void> {
    const viewState = this.extractViewState(profileHtml);

    const escolarButtonName = this.extractEscolarButtonName(profileHtml);

    const payload = new URLSearchParams();

    payload.set("sistemasForm", "sistemasForm");
    payload.set("javax.faces.ViewState", viewState);
    payload.set(escolarButtonName, escolarButtonName);

    const response = await this.http.post(
      `${PORTAL_BASE}/Portal/perfil.xhtml`,
      payload.toString(),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: PORTAL_BASE,
          Referer: `${PORTAL_BASE}/Portal/perfil.xhtml`,
        },
      }
    );

    const finalUrl = response.request?.res?.responseUrl ?? "";

    if (!finalUrl.includes("siiauescolar.siiau.udg.mx")) {
      throw new Error(
        `No se abrió SIIAU Escolar. URL final recibida: ${finalUrl}`
      );
    }
  }

  private async openEscolarEntry(): Promise<void> {
    await this.http.get(`${ESCOLAR_BASE}/wus/gupprincipal.emicore`, {
      headers: {
        Referer: `${PORTAL_BASE}/Portal/perfil.xhtml`,
      },
    });
  }

  private async openStartForm(): Promise<string> {
    const response = await this.http.get(
      `${ESCOLAR_BASE}/wus/gupprincipal.forma_inicio`,
      {
        headers: {
          Referer: `${ESCOLAR_BASE}/wus/gupprincipal.emicore`,
        },
      }
    );

    return response.data;
  }

  private async validateEscolarAccess(startHtml: string): Promise<string> {
    const $ = cheerio.load(startHtml);

    const codeFromForm =
      $('input[name="p_codigo_c"]').attr("value")?.trim() || this.code;

    const delegatedKey =
      $('input[name="p_clave_c"]').attr("value")?.trim() || "z";

    const payload = new URLSearchParams();

    payload.set("p_codigo_c", codeFromForm);
    payload.set("p_clave_c", delegatedKey);

    const response = await this.http.post(
      `${ESCOLAR_BASE}/wus/GUPPRINCIPAL.VALIDA_INICIO`,
      payload.toString(),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: `${ESCOLAR_BASE}/wus/gupprincipal.forma_inicio`,
        },
      }
    );

    const pidm = this.extractPidm(response.data);

    const framePayload = new URLSearchParams();
    framePayload.set("p_pidm_n", pidm);

    await this.http.post(
      `${ESCOLAR_BASE}/wus/gupprincipal.FrameMenu`,
      framePayload.toString(),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: `${ESCOLAR_BASE}/wus/GUPPRINCIPAL.VALIDA_INICIO`,
        },
      }
    );

    return pidm;
  }

  private async getCareersFromMenu(pidm: string): Promise<SiiauCareer[]> {
    const url =
      `${ESCOLAR_BASE}/wal/gupmenug.menu` +
      `?p_sistema_c=ALUMNOS` +
      `&p_sistemaid_n=3` +
      `&p_menupredid_n=236` +
      `&p_pidm_n=${encodeURIComponent(pidm)}`;

    const response = await this.http.get(url, {
      headers: {
        Referer: `${ESCOLAR_BASE}/wus/gupprincipal.FrameMenu`,
      },
    });

    const html = response.data;
    const $ = cheerio.load(html);

    const careers: SiiauCareer[] = [];

    $('select[name="p_carrera"] option').each((_, el) => {
      const value = $(el).attr("value")?.trim();
      const label = $(el).text().trim();

      if (!value || !value.includes("-")) return;

      const [code, admissionCycle] = value.split("-");

      careers.push({
        code,
        admissionCycle,
        label,
      });
    });

    return careers;
  }

  private parseKardex(html: string): SiiauKardexRow[] {
    const $ = cheerio.load(html);
    const rows: SiiauKardexRow[] = [];

    $("table tr").each((_, row) => {
      const cells = $(row)
        .find("td")
        .map((__, cell) =>
          $(cell)
            .text()
            .replace(/\u00a0/g, " ")
            .replace(/\s+/g, " ")
            .trim()
        )
        .get();

      if (cells.length < 6) {
        return;
      }

      const [
        nrc,
        courseCode,
        courseName,
        rawGrade,
        rawEvaluationType,
        rawCredits,
      ] = cells;

      if (
        !nrc ||
        !courseCode ||
        !courseName ||
        nrc.toUpperCase() === "ACTIVO" ||
        courseCode.toUpperCase() === "LICENCIATURA"
      ) {
        return;
      }

      /*
       * Ejemplos:
       *
       * "97 ( NOVENTA Y SIETE)"
       * "AC (ACREDITADO)"
       */
      const numericGradeMatch = rawGrade.match(/^(\d+(?:\.\d+)?)/);

      const grade = numericGradeMatch
        ? Number.parseFloat(numericGradeMatch[1])
        : null;

      /*
       * Extrae el código textual cuando no existe
       * una calificación numérica.
       *
       * Ejemplo:
       * "AC (ACREDITADO)" → "AC"
       */
      const gradeCodeMatch = rawGrade.match(/^([A-Z]+)\s*\(/i);

      const gradeCode = numericGradeMatch
        ? null
        : gradeCodeMatch?.[1]?.toUpperCase() || null;

      const gradeDescriptionMatch = rawGrade.match(/\((.*?)\)/);

      const gradeDescription =
        gradeDescriptionMatch?.[1]?.trim() || rawGrade || null;

      /*
       * Ejemplo:
       * "ORDINARIO (OE)"
       */
      const evaluationCodeMatch =
        rawEvaluationType.match(/\(([A-Z]+)\)\s*$/i);

      const evaluationCode =
        evaluationCodeMatch?.[1]?.toUpperCase() || null;

      const evaluationType =
        rawEvaluationType
          .replace(/\s*\([A-Z]+\)\s*$/i, "")
          .trim() || null;

      const creditsMatch = rawCredits.match(/\d+/);

      const credits = creditsMatch
        ? Number.parseInt(creditsMatch[0], 10)
        : 0;

      rows.push({
        nrc,
        courseCode,
        courseName,
        grade,
        gradeCode,
        gradeDescription,
        evaluationType,
        evaluationCode,
        credits,
      });
    });

    return rows;
  }

  private parseIngreso(html: string): SiiauIngreso {
    const $ = cheerio.load(html);

    const normalize = (value: string): string =>
      value
        .replace(/\u00a0/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const parseNumber = (value?: string): number | null => {
      if (!value) return null;

      const normalized = value.replace(",", ".").trim();
      const parsed = Number.parseFloat(normalized);

      return Number.isFinite(parsed) ? parsed : null;
    };

    const extractCareerCode = (
      careerText: string
    ): { code: string; name: string } => {
      const match = careerText.match(/^(.*?)\s*\(([A-Z0-9]+)\)\s*$/);

      if (!match) {
        return {
          code: "",
          name: normalize(careerText),
        };
      }

      return {
        name: normalize(match[1]),
        code: match[2].trim().toUpperCase(),
      };
    };

    /*
     * Datos generales del estudiante.
     */
    let studentCode = "";
    let studentName = "";

    $("th").each((_, element) => {
      const label = normalize($(element).text()).toLowerCase();

      if (label === "código:") {
        studentCode = normalize(
          $(element).next("td").text()
        );
      }

      if (label === "nombre:") {
        studentName = normalize(
          $(element).next("td").text()
        );
      }
    });

    /*
     * Carreras del estudiante.
     *
     * Cada carrera está dentro de una tabla que contiene:
     * Carrera, Nivel, Centro, Sede, Situación,
     * Ciclo de Admisión y Último ciclo.
     */
    const careers: SiiauIngresoCareer[] = [];

    $("table").each((_, table) => {
      const currentTable = $(table);

      /*
       * Ignora tablas contenedoras.
       * Solo queremos las tablas internas que no contienen otras tablas.
       */
      if (currentTable.find("table").length > 0) {
        return;
      }

      const tableText = normalize(currentTable.text());

      if (
        !tableText.includes("Carrera:") ||
        !tableText.includes("Nivel:") ||
        !tableText.includes("Centro:") ||
        !tableText.includes("Situación:")
      ) {
        return;
      }

      const values = new Map<string, string>();

      currentTable
        .find("tr")
        .each((__, row) => {
          const children = $(row).children("th, td");

          for (let index = 0; index < children.length; index++) {
            const element = children.eq(index);

            if (!element.is("th")) continue;

            const label = normalize(element.text())
              .replace(/:$/, "")
              .toLowerCase();

            const valueElement = children.eq(index + 1);

            if (!valueElement.is("td")) continue;

            const value = normalize(valueElement.text());

            if (label && value) {
              values.set(label, value);
            }
          }
        });

      const rawCareer = values.get("carrera");

      if (!rawCareer) return;

      const parsedCareer = extractCareerCode(rawCareer);

      careers.push({
        code: parsedCareer.code,
        name: parsedCareer.name,
        level: values.get("nivel") ?? "",
        center: values.get("centro") ?? "",
        campus: values.get("sede") ?? "",
        status: values.get("situación") ?? "",
        admissionCycle: values.get("ciclo de admisión") ?? "",
        lastCycle: values.get("último ciclo") ?? "",
      });
    });

    /*
     * Historial de admisión.
     *
     * Hay muchas celdas internas ocultas con horas.
     * Solo conservamos TD visibles.
     */
    const admissions: SiiauAdmissionRecord[] = [];

    $("table").each((_, table) => {
      const headers = $(table)
        .find("th")
        .map((__, header) => normalize($(header).text()))
        .get();

      const isAdmissionsTable =
        headers.includes("Ciclo") &&
        headers.includes("Tipo de admisión") &&
        headers.includes("PEP") &&
        headers.includes("PAA") &&
        headers.includes("PA") &&
        headers.includes("AV");

      if (!isAdmissionsTable) return;

      $(table)
        .find("tr")
        .each((__, row) => {
          const visibleCells = $(row)
            .children("td")
            .filter((___, cell) => {
              const element = $(cell);
              const style = element.attr("style") ?? "";
              const className = element.attr("class") ?? "";

              const hiddenByStyle = /display\s*:\s*none/i.test(style);
              const hiddenByClass = /^clase\d+$/i.test(className);

              return !hiddenByStyle && !hiddenByClass;
            })
            .map((___, cell) => normalize($(cell).text()))
            .get();

          /*
           * Estructura visible:
           *
           * 0 ciclo
           * 1 escuela de procedencia
           * 2 tipo de admisión
           * 3 PEP
           * 4 PAA
           * 5 PA
           * 6 AV
           * 7 carrera
           */
          if (visibleCells.length < 8) return;

          const [
            cycle,
            previousSchool,
            admissionType,
            pep,
            paa,
            pa,
            av,
            careerName,
          ] = visibleCells;

          if (!/^\d{4}-[AB]$/i.test(cycle)) {
            return;
          }

          admissions.push({
            cycle,
            previousSchool: previousSchool || null,
            admissionType,
            previousSchoolAverage: parseNumber(pep),
            academicAptitudeScore: parseNumber(paa),
            admissionScore: parseNumber(pa),
            voluntaryContribution: parseNumber(av),
            careerName,
          });
        });
    });

    if (!studentCode || !studentName) {
      throw new Error(
        "No se pudieron extraer los datos generales del módulo Ingreso"
      );
    }

    const uniqueCareers = Array.from(
      new Map(
        careers.map((career) => [
          `${career.code}-${career.admissionCycle}`,
          career,
        ])
      ).values()
    );

    return {
      student: {
        code: studentCode,
        name: studentName,
      },
      careers: uniqueCareers,
      admissions,
    };
  }

  private extractViewState(html: string): string {
    const $ = cheerio.load(html);

    const viewState = $('input[name="javax.faces.ViewState"]').attr("value");

    if (!viewState) {
      throw new Error("No se encontró javax.faces.ViewState");
    }

    return viewState;
  }

  private extractEscolarButtonName(html: string): string {
    const match = html.match(
      /\{'([^']+)':'\1'\},''\);return false"><img[^>]+><br\s*\/?>SIIAU Modulo Escolar/i
    );

    if (!match?.[1]) {
      throw new Error("No se encontró el botón de SIIAU Módulo Escolar");
    }

    return match[1];
  }

  private extractPidm(html: string): string {
    const $ = cheerio.load(html);

    const fromInput = $('input[name="p_pidm_n"]').attr("value")?.trim();

    if (fromInput) return fromInput;

    const match = html.match(/p_pidm_n["']?\s+value=["']?(\d+)/i);

    if (match?.[1]) return match[1];

    throw new Error("No se pudo extraer el PIDM");
  }
}