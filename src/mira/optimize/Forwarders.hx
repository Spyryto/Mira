package mira.optimize;

import haxe.ds.ObjectMap;
import mira.syntax.Definition;
import mira.syntax.Expr;
import mira.resolve.Symbols;
import mira.types.NumericGuard;
import mira.types.ScalarComparison;
import mira.types.NativeVariants.NativeCase;

private typedef Composition = {
    final outer:String;
    final inner:String;
}

private typedef Forward = {
    final selector:String;
    final host:Bool;
    final callable:Bool;
}

// Closed-world, checked, post-inference specialization. Only exact
// forwarding of all parameters in their original order is eligible.
// Retain real definitions for sections, effectful calls and entry roots.
class Forwarders {
    public static function run(program:Array<Definition>,guards:ObjectMap<Dynamic,NumericGuard>,
        comparisons:ObjectMap<Dynamic,ScalarComparison>,matches:ObjectMap<Dynamic,Array<NativeCase>>,
        presence:ObjectMap<Dynamic,Bool>,?nativeCalls:ObjectMap<Dynamic,String>):Void {
        final forwards = new Map<String,Forward>();
        final compositions = new Map<String,Composition>();
        final externs = new Map<String,Bool>();
        final nativeSelectors = new Map<String,String>();
        for (d in program) if (d.isExtern()) {
            externs.set(d.selector(),true);
            // Recognize a complete, exact native expression, not a string
            // template. No identifiers or snippets are substituted.
            if (nativeCalls != null && d.externPhp != null && d.externPhp.expression) {
                final code = StringTools.trim(d.externPhp.code);
                final args = [for (name in d.parameters) "$" + mira.resolve.Mangle.name(name)];
                if (args.length == 1) {
                    if (code == "strlen(" + args[0] + ")")
                        nativeSelectors.set(d.selector(),"strlen");
                    else if (code == "preg_split('//u', " + args[0] + ", -1, PREG_SPLIT_NO_EMPTY)")
                        nativeSelectors.set(d.selector(),"unicode_split");
                } else if (args.length == 2) {
                    for (builtin in ["str_contains","str_starts_with","str_ends_with"]) {
                        if (code == builtin + "(" + args[1] + ", " + args[0] + ")")
                            nativeSelectors.set(d.selector(),builtin);
                    }
                }
            }
        }
        for (d in program) {
            if (!d.isFunction() || d.origin.file == null || d.modulePath == null ||
                d.isAbstractContract || d.isExtern() || d.guiPrimitive || d.scalarValue != null ||
                d.body == null || guards.exists(d.body)) continue;
            final candidate:Null<Forward> = switch (d.body) {
                case HostCall(selector,args) if (exact(args,d.parameters,guards)):
                    {selector:selector,host:true,callable:false};
                case Apply(callee,arg) if (arg != null && !guards.exists(callee) && exact([arg],d.parameters,guards)):
                    switch (callee) {
                        case HostRef(name): {selector:name,host:true,callable:true};
                        default: null;
                    };
                case Call(selector,args) if (selector != d.selector() &&
                    Symbols.nativeSelectors().indexOf(selector) < 0 && exact(args,d.parameters,guards)):
                    {selector:selector,host:false,callable:false};
                default: null;
            };
            if (candidate != null) forwards.set(d.selector(),candidate);
            else if (d.parameters.length == 1) switch (d.body) {
                // A two-call template, not arbitrary substitution. Both callees
                // are resolved, named extern functions, and the parameter is
                // used once. Never move a host lookup ahead of a validation.
                case Call(outer,[nested]) if (externs.exists(outer) && !guards.exists(nested)):
                    switch (nested) {
                        case Call(inner,args) if (externs.exists(inner) && exact(args,d.parameters,guards)):
                            compositions.set(d.selector(),{outer:outer,inner:inner});
                        default:
                    }
                default:
            }
        }
        // Collapse chains only if they terminate; recursive forwarding is
        // not an optimization opportunity. Every intermediate was checked.
        final resolved = new Map<String,Forward>();
        for (selector => first in forwards) {
            final seen = new Map<String,Bool>();
            seen.set(selector,true);
            var next = first;
            var cycle = false;
            while (!next.host && forwards.exists(next.selector)) {
                if (seen.exists(next.selector)) { cycle = true; break; }
                seen.set(next.selector,true);
                next = forwards.get(next.selector);
            }
            if (!cycle) resolved.set(selector,next);
        }
        if (!resolved.keys().hasNext() && !compositions.keys().hasNext() && !nativeSelectors.keys().hasNext()) return;
        final pass = new ForwarderPass(resolved,compositions,guards,comparisons,matches,presence,nativeSelectors,nativeCalls);
        for (d in program) {
            if (d.body == null || d.isExtern() || d.isAbstractContract || d.guiPrimitive || d.scalarValue != null) continue;
            d.body = pass.walk(d.body,d.parameters);
        }
    }

    static function exact(args:Array<Expr>,parameters:Array<String>,guards:ObjectMap<Dynamic,NumericGuard>):Bool {
        if (args.length != parameters.length) return false;
        for (i in 0...args.length) {
            if (guards.exists(args[i])) return false;
            switch (args[i]) {
                case Name(name) if (name == parameters[i]):
                default: return false;
            }
        }
        return true;
    }
}

private class ForwarderPass {
    final forwards:Map<String,Forward>;
    final compositions:Map<String,Composition>;
    final guards:ObjectMap<Dynamic,NumericGuard>;
    final comparisons:ObjectMap<Dynamic,ScalarComparison>;
    final matches:ObjectMap<Dynamic,Array<NativeCase>>;
    final presence:ObjectMap<Dynamic,Bool>;
    final nativeSelectors:Map<String,String>;
    final nativeCalls:ObjectMap<Dynamic,String>;

    public function new(forwards,compositions,guards,comparisons,matches,presence,nativeSelectors,nativeCalls) {
        this.forwards = forwards;
        this.compositions = compositions;
        this.guards = guards;
        this.comparisons = comparisons;
        this.matches = matches;
        this.presence = presence;
        this.nativeSelectors = nativeSelectors;
        this.nativeCalls = nativeCalls;
    }

    // Reading a bound lexical variable or literal cannot execute a host
    // effect. Moving dispatch before effectful arguments is not allowed.
    // In particular a global read, projection or call remains a wrapper.
    function stable(expr:Expr,locals:Array<String>):Bool {
        if (guards.exists(expr)) return false;
        return switch (expr) {
            case Name(name): locals.indexOf(name) >= 0;
            case Numeric(_) | Text(_) | BooleanLiteral(_): true;
            default: false;
        };
    }

    static function carry<T>(map:ObjectMap<Dynamic,T>,source:Expr,dest:Expr):Void {
        if (map != null && map.exists(source)) map.set(dest,map.get(source));
    }

    public function walk(expr:Expr,locals:Array<String>):Expr {
        if (expr == null) return expr;
        final w = (value:Expr) -> walk(value,locals);
        final ws = (values:Array<Expr>) -> [for (value in values) w(value)];
        final out:Expr = switch (expr) {
            case Call(selector,args):
                final forwarded = forwards.get(selector);
                final rewritten = ws(args);
                if (forwarded != null && !Lambda.exists(args,a -> !stable(a,locals)))
                    forwarded.callable ? Apply(HostRef(forwarded.selector),rewritten[0]) :
                        forwarded.host ? HostCall(forwarded.selector,rewritten) : Call(forwarded.selector,rewritten);
                else {
                    final composition = compositions.get(selector);
                    if (composition != null && args.length == 1 && stable(args[0],locals))
                        Call(composition.outer,[Call(composition.inner,rewritten)]);
                    else Call(selector,rewritten);
                }
            case HostCall(selector,args): HostCall(selector,ws(args));
            case Section(selector,args): Section(selector,ws(args));
            case HostSection(selector,args): HostSection(selector,ws(args));
            case Sequence(items): Sequence(ws(items));
            case Record(keys,values): Record(keys,ws(values));
            case FieldGet(record,key): FieldGet(w(record),key);
            case OptionalFieldGet(record,key,option): OptionalFieldGet(w(record),key,option);
            case Match(input,tags,handlers): Match(w(input),tags,ws(handlers));
            case Variant(sum,tag,payload): Variant(sum,tag,payload == null ? null : w(payload));
            case ValidateResult(input,required,result): ValidateResult(w(input),required,result);
            case Validate(input,required,yes,no): Validate(w(input),required,w(yes),w(no));
            case Conditional(predicate,yes,no): Conditional(w(predicate),w(yes),w(no));
            case Binary(op,left,right): Binary(op,w(left),w(right));
            case OperatorSection(op,left,right): OperatorSection(op,w(left),w(right));
            case Apply(callee,arg): Apply(w(callee),arg == null ? null : w(arg));
            case Block(parameters,body): Block(parameters,walk(body,parameters.concat(locals)));
            case Local(name,value): Local(name,w(value));
            case Steps(items):
                final inner = locals.copy();
                final rewritten:Array<Expr> = [];
                for (item in items) {
                    rewritten.push(walk(item,inner));
                    switch (item) { case Local(name,_): inner.push(name); default: }
                }
                Steps(rewritten);
            default: expr;
        };
        // The emitter's evidence is attached to expression identity.
        // Never lose guards, scalar ABI facts or proven field presence.
        if (out != expr) {
            carry(guards,expr,out);
            carry(comparisons,expr,out);
            carry(matches,expr,out);
            carry(presence,expr,out);
        }
        if (nativeCalls != null) switch (out) {
            case Call(selector,args) if (nativeSelectors.exists(selector)):
                nativeCalls.set(out,nativeSelectors.get(selector));
            default:
        }
        return out;
    }
}
