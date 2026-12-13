// Minimal SQL-subset parser for unified federated queries.
// Supported grammar:
//
//   query    := SELECT items FROM ident [alias] joins* [WHERE predicate] [LIMIT n]
//   items    := item (',' item)* | '*'
//   item     := qualifiedIdent
//   joins    := (INNER? | LEFT OUTER?) JOIN ident [alias] ON qualifiedIdent = qualifiedIdent
//   predicate:= orExpr
//   orExpr   := andExpr (OR andExpr)*
//   andExpr  := primary (AND primary)*
//   primary  := '(' predicate ')' | qualifiedIdent op value
//             | qualifiedIdent IN '(' valueList ')'
//             | qualifiedIdent LIKE string
//   op       := '=' | '!=' | '<>' | '<' | '>' | '<=' | '>='
//   value    := string | number | TRUE | FALSE | NULL
//
// A qualifiedIdent is `alias.field` or a bare `entity`/`field`. Keywords are
// case-insensitive; identifiers are case-sensitive.

import type { CmpOp, JoinSpec, JoinType, Predicate, QueryAst, SelectItem } from "./ast.js";
import type { JsonValue } from "../types.js";

type Tok =
  | { t: "ident"; v: string }
  | { t: "string"; v: string }
  | { t: "number"; v: number }
  | { t: "punct"; v: string }
  | { t: "eof"; v: "" };

const KEYWORDS = new Set([
  "SELECT", "FROM", "WHERE", "LIMIT", "JOIN", "INNER", "LEFT", "OUTER", "ON",
  "AND", "OR", "IN", "LIKE", "AS", "TRUE", "FALSE", "NULL",
]);

class Lexer {
  private i = 0;
  constructor(private readonly src: string) {}

  tokenize(): Tok[] {
    const out: Tok[] = [];
    for (;;) {
      const t = this.next();
      out.push(t);
      if (t.t === "eof") break;
    }
    return out;
  }

  private next(): Tok {
    this.skipWs();
    if (this.i >= this.src.length) return { t: "eof", v: "" };
    const c = this.src[this.i];

    if (c === "'") return this.string();
    if (/[0-9]/.test(c) || (c === "-" && /[0-9]/.test(this.src[this.i + 1] ?? ""))) {
      return this.number();
    }
    if (/[A-Za-z_]/.test(c)) return this.ident();
    if ("=<>!".includes(c)) return this.op();
    if ("(),*".includes(c)) {
      this.i++;
      return { t: "punct", v: c };
    }
    throw new Error(`unexpected character '${c}' at position ${this.i}`);
  }

  private skipWs(): void {
    while (this.i < this.src.length && /\s/.test(this.src[this.i])) this.i++;
  }

  private string(): Tok {
    this.i++; // opening quote
    let v = "";
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (c === "'" && this.src[this.i + 1] === "'") {
        v += "'";
        this.i += 2;
      } else if (c === "'") {
        this.i++;
        return { t: "string", v };
      } else {
        v += c;
        this.i++;
      }
    }
    throw new Error("unterminated string literal");
  }

  private number(): Tok {
    const start = this.i;
    if (this.src[this.i] === "-") this.i++;
    while (this.i < this.src.length && /[0-9.]/.test(this.src[this.i])) this.i++;
    return { t: "number", v: Number(this.src.slice(start, this.i)) };
  }

  private ident(): Tok {
    const start = this.i;
    while (this.i < this.src.length && /[A-Za-z0-9_.]/.test(this.src[this.i])) this.i++;
    return { t: "ident", v: this.src.slice(start, this.i) };
  }

  private op(): Tok {
    const two = this.src.slice(this.i, this.i + 2);
    if (two === "!=" || two === "<=" || two === ">=" || two === "<>") {
      this.i += 2;
      return { t: "punct", v: two };
    }
    const one = this.src[this.i];
    this.i++;
    return { t: "punct", v: one };
  }
}

export class SqlError extends Error {}

class Parser {
  private toks: Tok[];
  private pos = 0;

  constructor(src: string) {
    this.toks = new Lexer(src).tokenize();
  }

  private peek(): Tok {
    return this.toks[this.pos];
  }
  private next(): Tok {
    return this.toks[this.pos++];
  }
  private isKeyword(kw: string): boolean {
    const t = this.peek();
    return t.t === "ident" && t.v.toUpperCase() === kw;
  }
  private expectKeyword(kw: string): void {
    if (!this.isKeyword(kw)) {
      throw new SqlError(`expected ${kw} but found ${this.describe(this.peek())}`);
    }
    this.next();
  }
  private expectPunct(p: string): void {
    const t = this.peek();
    if (t.t !== "punct" || t.v !== p) {
      throw new SqlError(`expected '${p}' but found ${this.describe(t)}`);
    }
    this.next();
  }
  private expectIdent(): string {
    const t = this.next();
    if (t.t !== "ident") throw new SqlError(`expected identifier but found ${this.describe(t)}`);
    return t.v;
  }
  private describe(t: Tok): string {
    if (t.t === "eof") return "end of input";
    return `'${t.t === "ident" || t.t === "string" || t.t === "punct" ? t.v : t.t}'`;
  }

  parseQuery(): QueryAst {
    this.expectKeyword("SELECT");
    const select = this.parseSelectItems();
    this.expectKeyword("FROM");
    const from = this.parseRange();
    const joins: JoinSpec[] = [];
    while (this.isJoinStart()) joins.push(this.parseJoin());
    let where: Predicate | undefined;
    if (this.isKeyword("WHERE")) {
      this.next();
      where = this.parsePredicate();
    }
    let limit: number | undefined;
    if (this.isKeyword("LIMIT")) {
      this.next();
      const n = this.next();
      if (n.t !== "number") throw new SqlError("LIMIT expects a number");
      limit = n.v;
    }
    if (this.peek().t !== "eof") {
      throw new SqlError(`unexpected trailing token ${this.describe(this.peek())}`);
    }
    return { select, from, joins, where, limit };
  }

  private parseSelectItems(): SelectItem[] {
    const items: SelectItem[] = [];
    for (;;) {
      if (this.peek().t === "punct" && this.peek().v === "*") {
        this.next();
        items.push({ raw: "*" });
      } else {
        items.push({ raw: this.expectIdent() });
      }
      if (this.peek().t === "punct" && this.peek().v === ",") {
        this.next();
        continue;
      }
      break;
    }
    return items;
  }

  private parseRange(): { entity: string; alias: string } {
    const entity = this.expectIdent();
    let alias = entity;
    if (this.isKeyword("AS")) {
      this.next();
      alias = this.expectIdent();
    } else {
      const t = this.peek();
      if (t.t === "ident" && !KEYWORDS.has(t.v.toUpperCase())) {
        alias = this.expectIdent();
      }
    }
    return { entity, alias };
  }

  private isJoinStart(): boolean {
    return (
      this.isKeyword("JOIN") ||
      this.isKeyword("INNER") ||
      this.isKeyword("LEFT")
    );
  }

  private parseJoin(): JoinSpec {
    let type: JoinType = "inner";
    if (this.isKeyword("INNER")) {
      this.next();
      this.expectKeyword("JOIN");
    } else if (this.isKeyword("LEFT")) {
      this.next();
      if (this.isKeyword("OUTER")) this.next();
      this.expectKeyword("JOIN");
      type = "left";
    } else {
      this.expectKeyword("JOIN");
    }
    const range = this.parseRange();
    this.expectKeyword("ON");
    const left = this.parseQualifiedRef();
    this.expectPunct("=");
    const right = this.parseQualifiedRef();
    return { type, entity: range.entity, alias: range.alias, left, right };
  }

  private parseQualifiedRef(): { entity: string; field: string } {
    const raw = this.expectIdent();
    const parts = raw.split(".");
    if (parts.length !== 2) {
      throw new SqlError(`'${raw}' is not a qualified field reference (expected entity.field)`);
    }
    return { entity: parts[0], field: parts[1] };
  }

  private parsePredicate(): Predicate {
    return this.parseOr();
  }

  private parseOr(): Predicate {
    let left = this.parseAnd();
    while (this.isKeyword("OR")) {
      this.next();
      const right = this.parseAnd();
      left = { kind: "or", operands: [left, right] };
    }
    return left;
  }

  private parseAnd(): Predicate {
    let left = this.parsePrimary();
    while (this.isKeyword("AND")) {
      this.next();
      const right = this.parsePrimary();
      left = { kind: "and", operands: [left, right] };
    }
    return left;
  }

  private parsePrimary(): Predicate {
    if (this.peek().t === "punct" && this.peek().v === "(") {
      this.next();
      const p = this.parsePredicate();
      this.expectPunct(")");
      return p;
    }
    return this.parseComparison();
  }

  private parseComparison(): Predicate {
    const field = this.expectIdent();
    const t = this.peek();

    if (t.t === "ident" && t.v.toUpperCase() === "IN") {
      this.next();
      this.expectPunct("(");
      const values: JsonValue[] = [];
      if (!(this.peek().t === "punct" && this.peek().v === ")")) {
        for (;;) {
          values.push(this.parseValue());
          if (this.peek().t === "punct" && this.peek().v === ",") {
            this.next();
            continue;
          }
          break;
        }
      }
      this.expectPunct(")");
      return { kind: "in", field, values };
    }

    if (t.t === "ident" && t.v.toUpperCase() === "LIKE") {
      this.next();
      const s = this.next();
      if (s.t !== "string") throw new SqlError("LIKE expects a string pattern");
      return { kind: "like", field, pattern: s.v };
    }

    if (t.t !== "punct") {
      throw new SqlError(`expected a comparison operator but found ${this.describe(t)}`);
    }
    this.next();
    const op = t.v as CmpOp;
    return { kind: "cmp", field, op, value: this.parseValue() };
  }

  private parseValue(): JsonValue {
    const t = this.next();
    if (t.t === "string" || t.t === "number") return t.v;
    if (t.t === "ident") {
      const u = t.v.toUpperCase();
      if (u === "TRUE") return true;
      if (u === "FALSE") return false;
      if (u === "NULL") return null;
      throw new SqlError(`unexpected identifier '${t.v}' where a value was expected`);
    }
    throw new SqlError(`expected a value but found ${this.describe(t)}`);
  }
}

export function parseSql(src: string): QueryAst {
  return new Parser(src).parseQuery();
}
