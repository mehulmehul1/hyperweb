// Minimal dependency-free JSON writer for the upstream fixture oracle.
//
// Numbers are printed with 17 significant digits (exact round-trip for IEEE
// doubles), -0 is normalized to 0, and non-finite values are rejected loudly:
// a NaN/Inf in a fixture always means a bug, never something to record.

#pragma once

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

namespace fx {

using std::string;
using std::vector;

inline string num(double v) {
  if (!std::isfinite(v)) {
    fprintf(stderr, "FATAL: non-finite number in fixture\n");
    exit(2);
  }
  if (v == 0) v = 0; // normalizes -0
  char buf[64];
  snprintf(buf, sizeof buf, "%.17g", v);
  return buf;
}

inline string num(long double v) { return num(double(v)); }
inline string num(int v) { return std::to_string(v); }
inline string num(long v) { return std::to_string(v); }
inline string num(unsigned v) { return std::to_string(v); }

inline string str(const string& s) {
  string r = "\"";
  for (char c: s) {
    switch (c) {
      case '"':  r += "\\\""; break;
      case '\\': r += "\\\\"; break;
      case '\n': r += "\\n"; break;
      case '\r': r += "\\r"; break;
      case '\t': r += "\\t"; break;
      default:
        if ((unsigned char)c < 0x20) {
          char buf[8];
          snprintf(buf, sizeof buf, "\\u%04x", (unsigned char)c);
          r += buf;
        }
        else r += c;
    }
  }
  return r + "\"";
}

inline string boolean(bool b) { return b ? "true" : "false"; }

/** Value: a lazily-built JSON value. Objects keep insertion order. */
struct Value;

using ValueList = vector<Value>;

struct Member {
  string key;
  Value* val;
};

struct Value {
  enum Kind { NUL, BOOL, NUMBER, STRING, ARRAY, OBJECT } kind = NUL;
  string scalar;                       // BOOL / NUMBER / STRING payload
  vector<Value*> items;                // ARRAY
  vector<std::pair<string, Value*>> members; // OBJECT

  static Value* make(Kind k) {
    Value* v = new Value();
    v->kind = k;
    return v;
  }

  static Value* of(double d) {
    Value* v = make(NUMBER);
    v->scalar = num(d);
    return v;
  }
  static Value* of(int i) {
    Value* v = make(NUMBER);
    v->scalar = num(i);
    return v;
  }
  static Value* of(const string& s) {
    Value* v = make(STRING);
    v->scalar = str(s);
    return v;
  }
  static Value* of(const char* s) { return of(string(s)); }
  static Value* of(bool b) {
    Value* v = make(BOOL);
    v->scalar = boolean(b);
    return v;
  }
  static Value* array() { return make(ARRAY); }
  static Value* object() { return make(OBJECT); }

  Value* push(Value* v) { items.push_back(v); return this; }
  Value* set(const string& k, Value* v) { members.emplace_back(k, v); return this; }

  void write(string& out, int indent = 0) const {
    string pad(indent, ' ');
    switch (kind) {
      case NUL:    out += "null"; break;
      case BOOL:
      case NUMBER:
      case STRING: out += scalar; break;
      case ARRAY:
        if (items.empty()) { out += "[]"; break; }
        out += "[\n";
        for (size_t i = 0; i < items.size(); i++) {
          out += string(indent + 1, ' ');
          items[i]->write(out, indent + 1);
          if (i + 1 < items.size()) out += ",";
          out += "\n";
        }
        out += pad + "]";
        break;
      case OBJECT:
        if (members.empty()) { out += "{}"; break; }
        out += "{\n";
        for (size_t i = 0; i < members.size(); i++) {
          out += string(indent + 1, ' ');
          out += str(members[i].first) + ": ";
          members[i].second->write(out, indent + 1);
          if (i + 1 < members.size()) out += ",";
          out += "\n";
        }
        out += pad + "}";
        break;
    }
  }

  string dump() const {
    string out;
    write(out);
    out += "\n";
    return out;
  }
};

/** Convenience builders. */
inline Value* arr() { return Value::array(); }
inline Value* obj() { return Value::object(); }

inline Value* nums(const vector<double>& xs) {
  Value* a = arr();
  for (double x: xs) a->push(Value::of(x));
  return a;
}

} // namespace fx
