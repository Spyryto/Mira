package mira.emit;

import mira.MiraError;
import mira.Target;
import mira.syntax.Expr;
import mira.resolve.Mangle;
import mira.resolve.Symbols;
import mira.types.NumericGuard;
import mira.types.ScalarComparison;
import mira.types.NativeVariants.NativeCase;
import haxe.ds.ObjectMap;

class SourceEmitter {
    public static function expression(
        expr:Expr,
        target:Target,
        scope:Array<String>,
        reservedHostNames:Array<String>,
        ?guards:ObjectMap<Dynamic,NumericGuard>,
        ?comparisons:ObjectMap<Dynamic,ScalarComparison>,
        ?scalarMatches:ObjectMap<Dynamic,Array<NativeCase>>,
        ?provenPresence:ObjectMap<Dynamic,Bool>, ?nativeCalls:ObjectMap<Dynamic,String>
    ):String {
        final emitted = switch (expr) {
            case Name(name):
                if (scope.indexOf(name) < 0) throw new MiraError("Unbound name " + name);
                final symbol = Mangle.name(name);
                target == Php ? "$" + symbol : symbol;

            case HostRef(name):
                hostAccess(name, target);

            case Numeric(value):
                value;

            case Text(value):
                switch (target) {
                    case JavaScript: haxe.Json.stringify(value);
                    case Php: phpString(value);
                }

            case BooleanLiteral(value):
                value ? "true" : "false";

            case FieldGet(record, key):
                // Evaluate the receiver once and preserve the same missing-key
                // error semantics as the first-class field accessor.
                if (provenPresence != null && provenPresence.exists(expr))
                    "(" + expression(record,target,scope,reservedHostNames,guards,comparisons,scalarMatches,provenPresence,nativeCalls) + ")["
                    + (target == Php ? phpString(key) : haxe.Json.stringify(key)) + "]";
                else "(" + expression(FieldAccessor(key), target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls)
                    + ")(" + expression(record, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls) + ")";

            case OptionalFieldGet(record,key,_):
                final value = target == Php ? "$__miraOptionalRecord" : "__miraOptionalRecord";
                final quoted = target == Php ? phpString(key) : haxe.Json.stringify(key);
                final present = optionalPresence(target,value,quoted);
                final some = target == Php ? "['tag' => 'Some', 'value' => " + value + "[" + quoted + "]]"
                    : "({tag: 'Some', value: " + value + "[" + quoted + "]})";
                final none = target == Php ? "['tag' => 'None']" : "({tag: 'None'})";
                final body = provenPresence != null && provenPresence.exists(expr) ? some : present + " ? " + some + " : " + none;
                final wrapper = target == Php ? "(static fn(" + value + ") => " + body + ")"
                    : "((" + value + ") => " + body + ")";
                wrapper + "(" + expression(record,target,scope,reservedHostNames,guards,comparisons,scalarMatches,provenPresence,nativeCalls) + ")";

            case FieldSection(key):
                expression(FieldAccessor(key), target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls);

            case FieldAccessor(key):
                final accessor = switch (target) {
                    case JavaScript:
                        final quoted = haxe.Json.stringify(key);
                        '((__miraFieldRecord) => { if (__miraFieldRecord == null'
                            + ' || !Object.hasOwn(__miraFieldRecord, ' + quoted + '))'
                            + ' throw new Error("Missing record field: " + ' + quoted + ');'
                            + ' return __miraFieldRecord[' + quoted + ']; })';
                    case Php:
                        final quoted = phpString(key);
                        "((static function($__miraFieldRecord) { if (!is_array($__miraFieldRecord)"
                            + " || !array_key_exists(" + quoted + ", $__miraFieldRecord))"
                            + " throw new \\RuntimeException('Missing record field: ' . " + quoted + ");"
                            + " return $__miraFieldRecord[" + quoted + "]; }))";
                };
                accessor;

            case Match(input,tags,handlers):
                final prefix = target == Php ? "$" : "";
                final v = prefix + "__miraMatchValue";
                final formals = [v];
                // Checked expression handlers need no allocated closures.
                // PHP snapshots captures as arguments AFTER the scrutinee, just
                // as the former handler closures were created after it.
                final captures = guards == null ? null : directMatchCaptures(handlers,scope);
                final direct = captures != null;
                // A directly matched optional projection need not allocate an Option.
                final fused = switch (input) {
                    case OptionalFieldGet(receiver,key,_) if (tags.length == 2 && tags.indexOf("Some") >= 0 && tags.indexOf("None") >= 0
                        && switch [handlers[tags.indexOf("Some")],handlers[tags.indexOf("None")]] {
                            case [Block(a,_),Block(b,_)]: a.length == 1 && b.length == 0;
                            default: false;
                        }):
                        {receiver:receiver,key:key};
                    default: null;
                };
                final args = [expression(fused == null ? input : fused.receiver,target,scope,reservedHostNames,guards, comparisons, scalarMatches, provenPresence,nativeCalls)];
                if (direct && target == Php) for (name in captures) {
                    final symbol = "$" + Mangle.name(name);
                    formals.push(symbol);
                    args.push(symbol);
                }
                final knownSome = fused != null && provenPresence != null && provenPresence.exists(input);
                final codes = scalarMatches == null ? null : scalarMatches.get(expr);
                final tag = codes != null ? v : target == Php ? v + "['tag']" : v + ".tag";
                final payload = target == Php ? v + "['value']" : v + ".value";
                final branches:Array<String> = [];
                for (i in 0...tags.length) {
                    final handler = prefix + "__miraMatchHandler" + i;
                    if (!direct) {
                        formals.push(handler);
                        args.push(expression(handlers[i],target,scope,reservedHostNames,guards, comparisons, scalarMatches, provenPresence,nativeCalls));
                    }
                    final arity = switch (handlers[i]) { case Block(parameters,_): parameters.length; default: 0; };
                    final predicate = fused != null
                        ? (tags[i] == "Some" ? "" : "!") + optionalPresence(target,v,target == Php ? phpString(fused.key) : haxe.Json.stringify(fused.key))
                        : codes == null
                        ? tag + " === " + (target == Php ? phpString(tags[i]) : haxe.Json.stringify(tags[i]))
                        : switch (codes[i]) {
                            case Literal(value): v + " === " + expression(value,target,scope,reservedHostNames);
                            case Payload(domain): nativeDomainTest(target,domain,v);
                        };
                    // Native payloads already are the original match value.
                    final argument = arity == 0 ? "" : fused != null
                        ? v + "[" + (target == Php ? phpString(fused.key) : haxe.Json.stringify(fused.key)) + "]"
                        : codes == null ? payload : v;
                    final action = if (direct) switch (handlers[i]) {
                        case Block(parameters,branch):
                            final binding = parameters.length == 0 ? "" :
                                (target == Php ? "$" : "const ") + Mangle.name(parameters[0]) + " = " + argument + "; ";
                            // A block scope isolates JS names; PHP returns immediately.
                            "{ " + binding + "return " + expression(branch,target,parameters.concat(scope),
                                reservedHostNames,guards,comparisons,scalarMatches,provenPresence,nativeCalls) + "; }";
                        default: throw new MiraError("Expected direct match handler");
                    } else "return " + handler + "(" + argument + ");";
                    if (knownSome) {
                        if (tags[i] == "Some") branches.push(action);
                    } else branches.push((fused != null && i == 1 ? "" : "if (" + predicate + ") ") + action);
                }
                branches.push("throw new " + (target == Php ? "\\RuntimeException" : "Error") + "('Mira unmatched sum alternative');");
                final body = branches.join(" ");
                final wrapper = target == Php ? "(static function(" + formals.join(", ") + ") { " + body + " })"
                    : "((" + formals.join(", ") + ") => { " + body + " })";
                wrapper + "(" + args.join(", ") + ")";

            case Variant(_,tag,payload):
                final fields = payload == null ? ["tag"] : ["tag","value"];
                final values:Array<Expr> = payload == null ? [Text(tag)] : [Text(tag),payload];
                expression(Record(fields,values),target,scope,reservedHostNames,guards, comparisons, scalarMatches, provenPresence,nativeCalls);
            case ValidateResult(input,required,_):
                final constraint = new NumericGuard();
                constraint.integer = mira.types.NumericRange.integerType(required);
                constraint.range = mira.types.NumericRange.ofType(required);
                final v = target == Php ? "$__miraValidationValue" : "__miraValidationValue";
                final choices = mira.types.TextChoices.ofType(required);
                final grammar = mira.grammar.GrammarMachine.ofType(required);
                final length = mira.types.ListLengths.ofType(required);
                final predicate = length != null ? lengthValidation(target,input,v,length)
                    : grammar != null ? grammarValidation(target,input,v,grammar)
                    : choices == null ? numericTests(target,constraint,v).join(" && ")
                    : textValidation(target,input,v,choices);
                final message = length != null ? "Invalid list cardinality" : grammar != null || choices != null ? "Invalid text value" : constraint.integer ? "Invalid Integer value" : "Invalid numeric value";
                final yes = target == Php ? "['tag' => 'Ok', 'value' => " + v + "]"
                    : "({tag: 'Ok', value: " + v + "})";
                final no = target == Php ? "['tag' => 'Err', 'value' => " + phpString(message) + "]"
                    : "({tag: 'Err', value: " + haxe.Json.stringify(message) + "})";
                final body = "(" + predicate + " ? " + yes + " : " + no + ")";
                final wrapper = target == Php ? "(static fn(" + v + ") => " + body + ")"
                    : "((" + v + ") => " + body + ")";
                wrapper + "(" + expression(input,target,scope,reservedHostNames,guards, comparisons, scalarMatches, provenPresence,nativeCalls) + ")";
            case Validate(input,required,success,failure):
                final constraint = new NumericGuard();
                constraint.integer = mira.types.NumericRange.integerType(required);
                constraint.range = mira.types.NumericRange.ofType(required);
                final prefix = target == Php ? "$" : "";
                final v = prefix + "__miraValidationValue";
                final yes = prefix + "__miraValidationSuccess";
                final no = prefix + "__miraValidationFailure";
                final choices = mira.types.TextChoices.ofType(required);
                final grammar = mira.grammar.GrammarMachine.ofType(required);
                final length = mira.types.ListLengths.ofType(required);
                final predicate = length != null ? lengthValidation(target,input,v,length)
                    : grammar != null ? grammarValidation(target,input,v,grammar)
                    : choices == null ? numericTests(target,constraint,v).join(" && ")
                    : textValidation(target,input,v,choices);
                final message = length != null ? "Invalid list cardinality" : grammar != null || choices != null ? "Invalid text value" : constraint.integer ? "Invalid Integer value" : "Invalid numeric value";
                final body = "(" + predicate + " ? " + yes + "(" + v + ") : " + no + "('" + message + "'))";
                final params = v + ", " + yes + ", " + no;
                final wrapper = target == Php ? "(static fn(" + params + ") => " + body + ")"
                    : "((" + params + ") => " + body + ")";
                wrapper + "(" + expression(input,target,scope,reservedHostNames,guards, comparisons, scalarMatches, provenPresence,nativeCalls) + ", "
                    + expression(success,target,scope,reservedHostNames,guards, comparisons, scalarMatches, provenPresence,nativeCalls) + ", "
                    + expression(failure,target,scope,reservedHostNames,guards, comparisons, scalarMatches, provenPresence,nativeCalls) + ")";

            case Conditional(predicate, whenTrue, whenFalse):
                "(" + expression(predicate, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls)
                    + " ? " + expression(whenTrue, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls)
                    + " : " + expression(whenFalse, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls) + ")";

            case Sequence(items):
                "[" + [for (item in items)
                    expression(item, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls)].join(", ") + "]";

            case Block(parameters, body):
                final names = [for (parameter in parameters) Mangle.name(parameter)];
                final formals = [for (name in names)
                    target == Php ? "$" + name : name];
                final innerScope = parameters.concat(scope);
                switch (body) {
                    case Steps(items):
                        final statements:Array<String> = [];
                        for (index in 0...(items.length - 1)) {
                            switch (items[index]) {
                                case Local(name, value):
                                    final rhs = expression(value, target,
                                        innerScope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls);
                                    final symbol = Mangle.name(name);
                                    statements.push((target == Php ? "$" : "const ")
                                        + symbol + " = " + rhs + ";");
                                    innerScope.unshift(name);
                                default:
                                    statements.push(expression(items[index], target,
                                        innerScope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls) + ";");
                            }
                        }
                        final last = expression(items[items.length - 1], target,
                            innerScope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls);
                        final contents = statements.join(" ") + " return " + last + ";";
                        switch (target) {
                            case JavaScript:
                                "((" + formals.join(", ") + ") => { "
                                    + contents + " })";
                            case Php:
                                // PHP anonymous functions need explicit lexical captures.
                                // Remove shadowed and duplicate names before using use(...).
                                final referenced:Array<String> = [];
                                referencedNames(body, parameters, referenced);
                                final seen = names.copy();
                                final captures:Array<String> = [];
                                for (outer in scope) {
                                    final name = Mangle.name(outer);
                                    if (referenced.indexOf(outer) >= 0
                                        && seen.indexOf(name) == -1) {
                                        seen.push(name);
                                        captures.push("$" + name);
                                    }
                                }
                                final use = captures.length == 0
                                    ? "" : " use (" + captures.join(", ") + ")";
                                "(function(" + formals.join(", ") + ")" + use
                                    + " { " + contents + " })";
                        }
                    default:
                        // Preserve compact native arrows for single-expression blocks.
                        final value = expression(body, target, innerScope,
                            reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls);
                        switch (target) {
                            case JavaScript: "((" + formals.join(", ") + ") => " + value + ")";
                            case Php: "(fn(" + formals.join(", ") + ") => " + value + ")";
                        }
                }

            case Steps(_):
                throw new MiraError("Steps can only occur inside a block");
            case Local(_, _):
                throw new MiraError("Local bindings can only occur in block steps");

            case Record(keys, values):
                final entries:Array<String> = [];
                for (index in 0...keys.length) {
                    final key = switch (target) {
                        case JavaScript: haxe.Json.stringify(keys[index]);
                        case Php: phpString(keys[index]);
                    };
                    final value = expression(values[index], target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls);
                    entries.push(switch (target) {
                        case JavaScript: (keys[index] == "__proto__" ? "[" + key + "]" : key) + ": " + value;
                        case Php: key + " => " + value;
                    });
                }
                switch (target) {
                    case JavaScript: "({" + entries.join(", ") + "})";
                    case Php: "([" + entries.join(", ") + "])";
                }

            case Binary(symbol, left, right):
                if (["+", "-", "*", "/", "%", "==", "!=", "<", ">", "<=", ">=", "AND", "OR"].indexOf(symbol) < 0) {
                    throw new MiraError("Unsupported operator " + symbol);
                }
                binarySource(symbol,expression(left,target,scope,reservedHostNames,guards, comparisons, scalarMatches, provenPresence,nativeCalls),
                    expression(right,target,scope,reservedHostNames,guards, comparisons, scalarMatches, provenPresence,nativeCalls),target,
                    comparisons == null ? null : comparisons.get(expr));

            case OperatorSection(symbol, left, right):
                operatorSection(symbol, left, right, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls, comparisons == null ? null : comparisons.get(expr));

            case Call(selector, arguments):
                final emittedArgs = [
                    for (arg in arguments) expression(arg, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls)
                ];
                final builtin = target == Php && nativeCalls != null ? nativeCalls.get(expr) : null;
                switch (builtin) {
                    case "strlen": "\\strlen(" + emittedArgs[0] + ")";
                    case "unicode_split": "\\preg_split('//u', " + emittedArgs[0] + ", -1, \\PREG_SPLIT_NO_EMPTY)";
                    case "str_contains" | "str_starts_with" | "str_ends_with":
                        // PHP evaluates named arguments in written order.
                        // Preserve the original needle-then-haystack calls,
                        // even when both arguments perform validation.
                        "\\" + builtin + "(needle: " + emittedArgs[0] + ", haystack: " + emittedArgs[1] + ")";
                    default: selectorCall(selector,emittedArgs,target,false);
                }

            case HostCall(selector, arguments):
                selectorCall(selector, [
                    for (arg in arguments) expression(arg, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls)
                ], target, true);

            case Section(selector, arguments):
                section(selector, arguments, target, scope, reservedHostNames, false, guards, comparisons, scalarMatches, provenPresence,nativeCalls);

            case HostSection(selector, arguments):
                section(selector, arguments, target, scope, reservedHostNames, true, guards, comparisons, scalarMatches, provenPresence,nativeCalls);

            case Apply(callee, arg):
                "(" + expression(callee, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls)
                    + ")(" + (arg == null ? "" : expression(arg, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls)) + ")";

            case Placeholder:
                throw new MiraError("A placeholder cannot be emitted outside a selector section");
        };
        return guards != null && guards.exists(expr) ? numericGuard(emitted,target,guards.get(expr)) : emitted;
    }

    // Statement lowering is deliberately confined to a named function's tail.
    // No hoisting across sibling operands, no change to lexical block values.
    // Null means that the normal expression emitter must be used.
    public static function tailStatements(expr:Expr,target:Target,scope:Array<String>,
        parameters:Array<String>,reservedHostNames:Array<String>,
        ?guards:ObjectMap<Dynamic,NumericGuard>,?comparisons:ObjectMap<Dynamic,ScalarComparison>,
        ?scalarMatches:ObjectMap<Dynamic,Array<NativeCase>>,?provenPresence:ObjectMap<Dynamic,Bool>, ?nativeCalls:ObjectMap<Dynamic,String>):Null<String> {
        if (guards == null || guards.exists(expr)) return null;
        final emit = (value:Expr,visible:Array<String>) -> expression(value,target,visible,reservedHostNames,guards,comparisons,scalarMatches,provenPresence,nativeCalls);
        return switch (expr) {
            case Conditional(predicate,yes,no):
                final a = tailStatements(yes,target,scope,parameters,reservedHostNames,guards,comparisons,scalarMatches,provenPresence,nativeCalls);
                final b = tailStatements(no,target,scope,parameters,reservedHostNames,guards,comparisons,scalarMatches,provenPresence,nativeCalls);
                if (a == null && b == null) null;
                else "if (" + emit(predicate,scope) + ") { " + (a == null ? "return " + emit(yes,scope) + ";" : a)
                    + " } else { " + (b == null ? "return " + emit(no,scope) + ";" : b) + " }";
            case Apply(callee,null):
                switch (callee) {
                    case Block(formals,body) if (formals.length == 0 && !guards.exists(callee) && !guards.exists(body)):
                        switch (body) {
                            case Steps(items) if (items.length > 0):
                                final free:Array<String> = [];
                                referencedNames(body,[],free);
                                // A PHP named function imports globals by reference;
                                // the old block captured them by value. Snapshot in
                                // the original scope order, then detach the local
                                // aliases. This is safe only on a returning path.
                                final snapshots:Array<String> = [];
                                var safeCaptures = true;
                                if (target == Php) for (outer in scope) {
                                    if (free.indexOf(outer) < 0 || parameters.indexOf(outer) >= 0) continue;
                                    final symbol = Mangle.name(outer);
                                    if (symbol == "__miraHost" || Lambda.exists(scope,n -> n != outer && Mangle.name(n) == symbol)) {
                                        safeCaptures = false;
                                        break;
                                    }
                                    if (snapshots.indexOf(symbol) < 0) snapshots.push(symbol);
                                }
                                if (!safeCaptures) null;
                                else {
                                    final visible = scope.copy();
                                    final nativeNames = [for (name in visible) Mangle.name(name)];
                                    final statements:Array<String> = [];
                                    for (i in 0...snapshots.length)
                                        statements.push("$__miraTailCapture" + i + " = $" + snapshots[i] + ";");
                                    for (i in 0...snapshots.length) {
                                        final name = "$" + snapshots[i];
                                        statements.push("unset(" + name + "); " + name + " = $__miraTailCapture" + i + ";");
                                        statements.push("unset($__miraTailCapture" + i + ");");
                                    }
                                    var safe = true;
                                    for (index in 0...(items.length-1)) {
                                        switch (items[index]) {
                                            case Local(name,value):
                                                final symbol = Mangle.name(name);
                                                if (symbol == "__miraHost" || nativeNames.indexOf(symbol) >= 0 || guards.exists(items[index])) {
                                                    safe = false;
                                                } else if (safe) {
                                                    statements.push((target == Php ? "$" : "const ") + symbol + " = " + emit(value,visible) + ";");
                                                    visible.unshift(name);
                                                    nativeNames.push(symbol);
                                                }
                                            default: if (safe) statements.push(emit(items[index],visible) + ";");
                                        }
                                    }
                                    if (!safe) null;
                                    else {
                                        statements.push("return " + emit(items[items.length-1],visible) + ";");
                                        statements.join(" ");
                                    }
                                }
                            default: null;
                        }
                    default: null;
                }
            default: null;
        };
    }

    // The generated parameter has its own scope; the operand is evaluated once.
    // Explicit validation is a boundary operation. A literal needs no
    // runtime membership test; unknown inputs use portable strict equality.
    static function lengthValidation(target:Target,input:Expr,value:String,length:mira.types.NumericRange):String {
        switch (input) {
            case Sequence(items): return length.contains(items.length) ? "true" : "false";
            default:
        }
        final n = target == Php ? "\\count(" + value + ")" : value + ".length";
        final shape = target == Php ? "\\is_array(" + value + ") && \\array_is_list(" + value + ")" : "Array.isArray(" + value + ")";
        final tests = [shape];
        if (length.low > 0) tests.push(n + " >= " + Std.string(length.low));
        if (length.high < mira.types.ListLengths.domain().high) tests.push(n + " <= " + Std.string(length.high));
        return "(" + tests.join(" && ") + ")";
    }

    static function grammarValidation(target:Target,input:Expr,value:String,machine:mira.grammar.GrammarMachine):String {
        return switch (input) {
            case Text(text): machine.matches(text) ? "true" : "false";
            case Numeric(_) | BooleanLiteral(_): "false";
            default: machine.predicate(target == Php ? "php" : "js",value);
        };
    }

    static function textValidation(target:Target,input:Expr,value:String,choices:mira.types.TextChoices):String {
        switch (input) {
            case Text(text): return choices.values.indexOf(text) >= 0 ? "true" : "false";
            default:
        }
        return "(" + [for (choice in choices.values) value + " === " + (target == Php ? phpString(choice) : haxe.Json.stringify(choice))].join(" || ") + ")";
    }

    static function optionalPresence(target:Target,value:String,key:String):String
        return target == Php ? "array_key_exists(" + key + ", " + value + ")"
            : "Object.hasOwn(" + value + ", " + key + ")";

    static function nativeDomainTest(target:Target,domain:String,value:String):String {
        if (target == JavaScript) return "typeof " + value + " === " + haxe.Json.stringify(domain);
        return switch (domain) {
            case "number": "(is_int(" + value + ") || is_float(" + value + "))";
            case "string": "is_string(" + value + ")";
            case "boolean": "is_bool(" + value + ")";
            default: throw new MiraError("Unknown native payload domain " + domain);
        };
    }

    static function numericTests(target:Target,guard:NumericGuard,v:String):Array<String> {
        final tests:Array<String> = target == Php
            ? ["(\\is_int(" + v + ") || \\is_float(" + v + "))", "\\is_finite(" + v + ")"]
            : ["typeof " + v + " === \"number\"", "(" + v + " - " + v + ") === 0"];
        if (guard.integer) {
            tests.push(v + " >= -9007199254740991");
            tests.push(v + " <= 9007199254740991");
            tests.push(target == Php ? "\\floor(" + v + ") == " + v : v + " % 1 === 0");
        }
        if (guard.range != null) {
            final r = guard.range;
            if (Math.isFinite(r.low)) tests.push(v + (r.lowClosed ? " >= " : " > ") + Std.string(r.low));
            if (Math.isFinite(r.high)) tests.push(v + (r.highClosed ? " <= " : " < ") + Std.string(r.high));
        }
        return tests;
    }

    static function numericGuard(value:String,target:Target,guard:NumericGuard):String {
        final v = target == Php ? "$__miraNumericValue" : "__miraNumericValue";
        final tests = numericTests(target,guard,v);
        final message = guard.integer ? "Mira Integer constraint violated" : "Mira numeric refinement violated";
        final body = "if (!(" + tests.join(" && ") + ")) throw new "
            + (target == Php ? "\\RuntimeException" : "Error") + "('" + message + "'); return " + v + ";";
        return (target == Php ? "(static function(" + v + ") { " + body + " })"
            : "((" + v + ") => { " + body + " })") + "(" + value + ")";
    }

    // Collect only lexical names actually referenced by a block body.
    // Nested blocks introduce their own parameters, but references to
    // enclosing parameters remain captures for their ancestors.
    static function directMatchCaptures(handlers:Array<Expr>,scope:Array<String>):Null<Array<String>> {
        final captures:Array<String> = [];
        final parametersSeen:Array<String> = [];
        for (handler in handlers) switch (handler) {
            case Block(parameters,body) if (parameters.length <= 1):
                switch (body) { case Steps(_): return null; default: }
                final free:Array<String> = [];
                referencedNames(body,parameters,free);
                for (name in free) {
                    if (scope.indexOf(name) < 0) return null;
                    if (captures.indexOf(name) < 0) captures.push(name);
                }
                for (name in parameters) if (parametersSeen.indexOf(name) < 0) parametersSeen.push(name);
            default: return null;
        }
        // Never introduce new native-name collisions into the dispatcher.
        // Ordinary lexical shadowing of the same Mira name is safe.
        for (name in captures) {
            final symbol = Mangle.name(name);
            if (symbol == "__miraHost") return null;
            for (other in captures.concat(parametersSeen))
                if (other != name && Mangle.name(other) == symbol) return null;
        }
        return captures;
    }

    static function referencedNames(value:Expr, bound:Array<String>,
        names:Array<String>):Void {
        switch (value) {
            case Name(name):
                if (bound.indexOf(name) == -1 && names.indexOf(name) == -1)
                    names.push(name);
            case FieldGet(receiver, _) | OptionalFieldGet(receiver,_,_):
                referencedNames(receiver, bound, names);
            case Match(input,_,handlers):
                referencedNames(input,bound,names); for (handler in handlers) referencedNames(handler,bound,names);
            case Variant(_,_,payload): if (payload != null) referencedNames(payload,bound,names);
            case ValidateResult(input,_,_): referencedNames(input,bound,names);
            case Validate(input,_,success,failure):
                referencedNames(input,bound,names);
                referencedNames(success,bound,names);
                referencedNames(failure,bound,names);
            case Conditional(test, whenTrue, whenFalse):
                referencedNames(test, bound, names);
                referencedNames(whenTrue, bound, names);
                referencedNames(whenFalse, bound, names);
            case Steps(items):
                final visible = bound.copy();
                for (item in items) {
                    switch (item) {
                        case Local(name, initializer):
                            referencedNames(initializer, visible, names);
                            visible.push(name);
                        default:
                            referencedNames(item, visible, names);
                    }
                }
            case Local(_, initializer):
                referencedNames(initializer, bound, names);
            case Sequence(items) | Call(_, items) | HostCall(_, items)
                | Section(_, items) | HostSection(_, items):
                for (item in items) referencedNames(item, bound, names);
            case Record(_, values):
                for (item in values) referencedNames(item, bound, names);
            case Binary(_, left, right) | OperatorSection(_, left, right):
                referencedNames(left, bound, names);
                referencedNames(right, bound, names);
            case Apply(callee, argument):
                referencedNames(callee, bound, names);
                if (argument != null) referencedNames(argument, bound, names);
            case Block(parameters, body):
                referencedNames(body, parameters.concat(bound), names);
            default:
        }
    }

    public static function hostAccess(name:String, target:Target):String {
        return switch (target) {
            case JavaScript: '__miraHost[' + haxe.Json.stringify(name) + ']';
            case Php: "$GLOBALS[\"__miraHost\"][" + phpString(name) + "]";
        };
    }

    // Known checked scalars need only a native operator. At an erased
    // polymorphic or unchecked site, compare strictly except for a mixed
    // int/float pair. Never use PHP's loose string/boolean comparison.
    // The wrapper evaluates each operand once and has no global helper.
    static function binarySource(symbol:String,left:String,right:String,target:Target,?comparison:ScalarComparison):String {
        // PHP % truncates both operands to integers; Mira Number remainder
        // follows JS % (truncating quotient, not Euclidean modulo).
        // The same path serves ordinary expressions and operator sections.
        if (target == Php && symbol == "%")
            return "\\fmod(" + left + ", " + right + ")";
        if (symbol == "==" || symbol == "!=") {
            if (target == Php && comparison == ScalarComparison.Numeric)
                return "(" + left + " " + symbol + " " + right + ")";
            if (target == Php && comparison == null) {
                final a = "$__miraEqA";
                final b = "$__miraEqB";
                final mixed = "((\\is_int(" + a + ") && \\is_float(" + b + ")) || (\\is_float(" + a + ") && \\is_int(" + b + ")))";
                final test = "(" + a + " === " + b + " || (" + mixed + " && " + a + " == " + b + "))";
                return "(static fn(" + a + ", " + b + ") => " + (symbol == "!=" ? "!" : "") + test + ")(" + left + ", " + right + ")";
            }
            return "(" + left + (symbol == "==" ? " === " : " !== ") + right + ")";
        }
        return "(" + left + " " + (symbol == "AND" ? "&&" : symbol == "OR" ? "||" : symbol) + " " + right + ")";
    }

    static function operatorSection(
        symbol:String,
        left:Expr,
        right:Expr,
        target:Target,
        scope:Array<String>,
        reservedHostNames:Array<String>,
        ?guards:ObjectMap<Dynamic,NumericGuard>,
        ?comparisons:ObjectMap<Dynamic,ScalarComparison>,
        ?scalarMatches:ObjectMap<Dynamic,Array<NativeCase>>,
        ?provenPresence:ObjectMap<Dynamic,Bool>, ?nativeCalls:ObjectMap<Dynamic,String>,
        ?comparison:ScalarComparison
    ):String {
        if (["+", "-", "*", "/", "%", "==", "!=", "<", ">", "<=", ">=", "AND", "OR"].indexOf(symbol) < 0) {
            throw new MiraError("Unsupported operator section " + symbol);
        }
        final parameters:Array<String> = [];
        final operands:Array<String> = [];
        for (operand in [left, right]) {
            switch (operand) {
                case Placeholder:
                    final parameter = freshParameter(parameters, scope, reservedHostNames);
                    parameters.push(parameter);
                    operands.push(target == Php ? "$" + parameter : parameter);
                default:
                    operands.push(expression(operand, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls));
            }
        }
        if (parameters.length == 0) throw new MiraError("Operator section needs a placeholder");
        final formals = [for (parameter in parameters)
            target == Php ? "$" + parameter : parameter];
        final body = binarySource(symbol,operands[0],operands[1],target,comparison);
        return switch (target) {
            case JavaScript: "((" + formals.join(", ") + ") => " + body + ")";
            case Php: "(fn(" + formals.join(", ") + ") => " + body + ")";
        };
    }

    static function section(
        selector:String,
        arguments:Array<Expr>,
        target:Target,
        scope:Array<String>,
        reservedHostNames:Array<String>,
        fromHost:Bool,
        ?guards:ObjectMap<Dynamic,NumericGuard>,
        ?comparisons:ObjectMap<Dynamic,ScalarComparison>,
        ?scalarMatches:ObjectMap<Dynamic,Array<NativeCase>>,
        ?provenPresence:ObjectMap<Dynamic,Bool>, ?nativeCalls:ObjectMap<Dynamic,String>
    ):String {
        final params:Array<String> = [];
        final emittedArgs:Array<String> = [];
        for (argument in arguments) {
            switch (argument) {
                case Placeholder:
                    final param = freshParameter(params, scope, reservedHostNames);
                    params.push(param);
                    emittedArgs.push(target == Php ? "$" + param : param);
                default:
                    emittedArgs.push(expression(argument, target, scope, reservedHostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls));
            }
        }
        if (params.length == 0) throw new MiraError("A section needs a placeholder");

        final body = selectorCall(selector, emittedArgs, target, fromHost);
        final formals = [for (param in params) target == Php ? "$" + param : param];
        return switch (target) {
            case JavaScript: "((" + formals.join(", ") + ") => " + body + ")";
            case Php: "(fn(" + formals.join(", ") + ") => " + body + ")";
        };
    }

    static function selectorCall(
        selector:String,
        arguments:Array<String>,
        target:Target,
        fromHost:Bool
    ):String {
        if (!fromHost && selector == Symbols.RECORD_UPDATE)
            return recordUpdate(arguments, target);
        if (!fromHost && Symbols.collectionSelectors().indexOf(selector) >= 0)
            return collectionCall(selector, arguments, target);
        final callee = fromHost
            ? hostAccess(selector, target)
            : Mangle.selector(selector.substr(0, selector.length - 1).split(":"));
        // PHP cannot invoke a named function through "(name)(args)":
        // it would resolve 'name' as a constant. Host array callables do
        // require the parentheses, ordinary functions do not.
        return (fromHost ? "(" + callee + ")" : callee)
            + "(" + arguments.join(", ") + ")";
    }


    // JS and PHP use their native shallow-copy operations. Empty arrays
    // are accepted as empty records on both targets because PHP cannot
    // distinguish them. Integer-shaped keys are outside this operation's
    // portable record subset.
    static function recordUpdate(arguments:Array<String>, target:Target):String {
        final callable = switch (target) {
            case JavaScript:
                '((a, b) => { const valid = v => v != null'
                + ' && ((Array.isArray(v) && v.length === 0)'
                + ' || Object.prototype.toString.call(v) === "[object Object]")'
                + ' && Object.keys(v).every(k => !/^-?(0|[1-9][0-9]*)$/.test(k));'
                + ' if (!valid(a) || !valid(b)) throw new Error("update:with: expects records with non-integer keys");'
                + ' return {...a, ...b}; })';
            case Php:
                "((static function($a, $b) { "
                + "$valid = static function($v) { if (!is_array($v)) return false;"
                + " foreach (array_keys($v) as $k) if (!is_string($k)"
                + " || preg_match('/^-?(0|[1-9][0-9]*)$/D', $k)) return false;"
                + " return true; };"
                + " if (!$valid($a) || !$valid($b)) throw new \\RuntimeException('update:with: expects records with non-integer keys');"
                + " return array_replace($a, $b); }))";
        };
        return callable + "(" + arguments.join(", ") + ")";
    }


    static function collectionCall(selector:String, arguments:Array<String>, target:Target):String {
        if (selector == "length of:") {
            final value = arguments[0];
            return switch (target) {
                case JavaScript: '((items) => { if (!Array.isArray(items)) throw new Error("length of: expects a list"); return items.length; })(' + value + ')';
                case Php: "((static function($items) { if (!is_array($items) || !array_is_list($items)) throw new \\RuntimeException('length of: expects a list'); return count($items); }))(" + value + ")";
            };
        }
        if (selector == "index:by:") {
            final callable = switch (target) {
                case JavaScript:
                    '((items, project) => { if (!Array.isArray(items)) throw new Error("index:by: expects a list"); '
                    + 'if (typeof project !== "function") throw new Error("Expected collection callback"); '
                    + 'const index = new Map(); for (const item of items) { const key = project(item); '
                    + 'if (typeof key !== "string") throw new Error("Expected Text index key"); '
                    + 'const bucket = index.get(key); if (bucket === undefined) index.set(key, [item]); else bucket.push(item); } '
                    + 'return key => { if (typeof key !== "string") throw new Error("Expected Text index key"); return index.get(key) ?? []; }; })';
                case Php:
                    "((static function($items, $project) { if (!is_array($items) || !array_is_list($items)) throw new \\RuntimeException('index:by: expects a list'); "
                    + "if (!($project instanceof \\Closure)) throw new \\RuntimeException('Expected collection callback'); "
                    + "$index = []; foreach ($items as $item) { $key = $project($item); "
                    + "if (!is_string($key)) throw new \\RuntimeException('Expected Text index key'); $index['k:' . $key][] = $item; } "
                    + "return static function($key) use ($index) { if (!is_string($key)) throw new \\RuntimeException('Expected Text index key'); return $index['k:' . $key] ?? []; }; }))";
            };
            return callable + "(" + arguments.join(", ") + ")";
        }
        final any = selector == "any:satisfies:";
        final quantifier = any || selector == "all:satisfy:";
        final append = selector == "append:to:";
        final fold = selector == "fold:with:from:";
        final map = selector == "map:with:" || selector == "collect:with:";
        final remove = selector == "remove:if:";
        final message = selector + " expects a list";
        final callable = switch (target) {
            case JavaScript:
                final formals = append ? "item, items" : fold ? "items, callback, seed" : "items, callback";
                final check = 'if (!Array.isArray(items)) throw new Error(' + haxe.Json.stringify(message) + '); ';
                final cb = append ? "" : 'if (typeof callback !== "function") throw new Error("Expected collection callback"); ';
                final body = if (append) 'return [...items, item];'
                    else if (fold) 'return items.reduce((acc, item) => callback(acc, item), seed);'
                    else if (map) 'return items.map(item => callback(item));'
                    else if (quantifier) 'return items.' + (any ? 'some' : 'every') + '(item => { const keep = callback(item); if (typeof keep !== "boolean") throw new Error("Expected Boolean predicate"); return keep; });'
                    else 'return items.filter(item => { const keep = callback(item); '
                        + 'if (typeof keep !== "boolean") throw new Error("Expected Boolean predicate"); return '
                        + (remove ? '!keep' : 'keep') + '; });';
                '((' + formals + ') => { ' + check + cb + body + ' })';
            case Php:
                final formals = append ? "$item, $items" : fold ? "$items, $callback, $seed" : "$items, $callback";
                final check = "if (!is_array($items) || !array_is_list($items)) throw new \\RuntimeException("
                    + phpString(message) + "); ";
                final cb = append ? "" : "if (!($callback instanceof \\Closure)) throw new \\RuntimeException('Expected collection callback'); ";
                final body = if (append) "$items[] = $item; return $items;"
                    else if (fold) "return array_reduce($items, $callback, $seed);"
                    else if (map) "return array_map($callback, $items);"
                    else if (quantifier) "foreach ($items as $item) { $keep = $callback($item); if (!is_bool($keep)) throw new \\RuntimeException('Expected Boolean predicate'); if (" + (any ? "$keep" : "!$keep") + ") return " + (any ? "true" : "false") + "; } return " + (any ? "false" : "true") + ";"
                    else "return array_values(array_filter($items, static function($item) use ($callback) { "
                        + "$keep = $callback($item); if (!is_bool($keep)) throw new \\RuntimeException('Expected Boolean predicate'); return "
                        + (remove ? "!$keep" : "$keep") + "; }));";
                "((static function(" + formals + ") { " + check + cb + body + " }))";
        };
        return callable + "(" + arguments.join(", ") + ")";
    }

    static function freshParameter(
        parameters:Array<String>, scope:Array<String>, reservedHostNames:Array<String>
    ):String {
        var candidate = "__miraSection" + parameters.length;
        while (parameters.indexOf(candidate) >= 0
            || reservedHostNames.indexOf(candidate) >= 0
            || shadowsLocal(candidate, scope)) {
            candidate += "_";
        }
        return candidate;
    }

    static function shadowsLocal(candidate:String, scope:Array<String>):Bool {
        for (name in scope) if (Mangle.name(name) == candidate) return true;
        return false;
    }

    static function phpString(value:String):String {
        final escaped = StringTools.replace(
            StringTools.replace(value, "\\", "\\\\"),
            "'", "\\'"
        );
        return "'" + escaped + "'";
    }
}
