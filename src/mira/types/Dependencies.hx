package mira.types;

import mira.syntax.Definition;
import mira.syntax.Expr;

// Strongly connected components of resolved declarations. Edges refer to
// global names/selectors only; local scopes shadow names, never selectors.
class Dependencies {
    final edges = new Map<String,Array<String>>();
    final indices = new Map<String,Int>();
    final low = new Map<String,Int>();
    final stack:Array<String> = [];
    final onStack = new Map<String,Bool>();
    final groups:Array<Array<String>> = [];
    var next = 0;
    final nativeCalls:Null<haxe.ds.ObjectMap<Dynamic,String>>;
    final hostByDefinition:Null<haxe.ds.ObjectMap<Definition,Array<String>>>;
    var currentHosts:Null<Map<String,Bool>>;

    public function new(program:Array<Definition>,orderComponents:Bool = true, ?nativeCalls:haxe.ds.ObjectMap<Dynamic,String>, captureHost:Bool = false) {
        this.nativeCalls = nativeCalls;
        hostByDefinition = captureHost ? new haxe.ds.ObjectMap<Definition,Array<String>>() : null;
        for (d in program) if (!d.isStatement)
            edges.set(d.isFunction() ? d.selector() : d.name, []);
        for (d in program) if (!d.isStatement) {
            final name = d.isFunction() ? d.selector() : d.name;
            final found = new Map<String,Bool>();
            scan(d,d.parameters.copy(),found);
            final deps = [for (key in found.keys()) if (edges.exists(key)) key];
            deps.sort(Reflect.compare);
            edges.set(name,deps);
        }
        if (!orderComponents) return;
        // Preserve source order for independent components.
        for (d in program) if (!d.isStatement) {
            final name = d.isFunction() ? d.selector() : d.name;
            if (!indices.exists(name)) visit(name);
        }
    }

    // Reachability uses the same scope-aware AST walk as inference.
    public function reachable(roots:Array<String>,statements:Array<Definition>):Map<String,Bool> {
        final pending = roots.copy();
        final found = new Map<String,Bool>();
        for (d in statements) scan(d,[],found);
        for (name in found.keys()) pending.push(name);
        final live = new Map<String,Bool>();
        while (pending.length > 0) {
            final name = pending.pop();
            if (!edges.exists(name) || live.exists(name)) continue;
            live.set(name,true);
            for (dep in edges.get(name)) pending.push(dep);
        }
        return live;
    }

    // Reuse the dependency traversal; only report definitions that survived pruning.
    function scan(d:Definition,locals:Array<String>,found:Map<String,Bool>):Void {
        if (d.isAbstractContract || d.body == null) return;
        if (hostByDefinition != null) currentHosts = new Map<String,Bool>();
        walk(d.body,locals,found);
        if (hostByDefinition != null) {
            hostByDefinition.set(d,[for (name in currentHosts.keys()) name]);
            currentHosts = null;
        }
    }

    public function hostRequirements(kept:Array<Definition>):Dynamic {
        final required = new Map<String,Bool>();
        final opaqueExterns:Array<String> = [];
        for (d in kept) {
            final names = hostByDefinition.get(d);
            if (names != null) for (name in names) required.set(name,true);
            if (d.isExtern()) opaqueExterns.push(d.selector());
        }
        final names = [for (name in required.keys()) name];
        names.sort(Reflect.compare);
        opaqueExterns.sort(Reflect.compare);
        return {version:1,scope:"retained-resolved-host-references",required:names,opaqueExterns:opaqueExterns,
            definitions:definitionRequirements(kept)};
    }

    // Tarjan already gives dependency-first strongly connected components.
    // Compute each component's requirements once, including recursive peers.
    // A reference to a function/value is not proof that it is invoked.
    function definitionRequirements(kept:Array<Definition>):Array<Dynamic> {
        final definitions = new Map<String,Definition>();
        final direct = new Map<String,Array<String>>();
        for (d in kept) if (!d.isStatement) {
            final name = d.isFunction() ? d.selector() : d.name;
            definitions.set(name,d);
            final refs = hostByDefinition.get(d);
            final names = refs == null ? [] : refs.copy();
            names.sort(Reflect.compare);
            direct.set(name,names);
            if (!indices.exists(name)) visit(name);
        }
        final summaries = new Map<String,{required:Array<String>,opaqueExterns:Array<String>}>();
        for (group in groups) {
            final required = new Map<String,Bool>();
            final opaque = new Map<String,Bool>();
            for (name in group) {
                for (ref in direct.get(name)) required.set(ref,true);
                if (definitions.get(name).isExtern()) opaque.set(name,true);
                for (dep in edges.get(name)) {
                    final previous = summaries.get(dep);
                    if (previous != null) {
                        for (ref in previous.required) required.set(ref,true);
                        for (ref in previous.opaqueExterns) opaque.set(ref,true);
                    }
                }
            }
            final names = [for (name in required.keys()) name];
            final externs = [for (name in opaque.keys()) name];
            names.sort(Reflect.compare);
            externs.sort(Reflect.compare);
            final summary = {required:names,opaqueExterns:externs};
            for (name in group) summaries.set(name,summary);
        }
        final names = [for (name in definitions.keys()) name];
        names.sort(Reflect.compare);
        return [for (name in names) {
            name:name,
            module:definitions.get(name).modulePath,
            kind:definitions.get(name).isFunction() ? "function" : "value",
            direct:direct.get(name),
            required:summaries.get(name).required,
            opaqueExterns:summaries.get(name).opaqueExterns
        }];
    }

    public function ordered():Array<Array<String>> return groups;
    public function recursive(group:Array<String>):Bool
        return group.length > 1 || edges.get(group[0]).indexOf(group[0]) >= 0;

    function visit(name:String):Void {
        indices.set(name,next);
        low.set(name,next++);
        stack.push(name);
        onStack.set(name,true);
        for (dep in edges.get(name)) {
            if (!indices.exists(dep)) {
                visit(dep);
                if (low.get(dep) < low.get(name)) low.set(name,low.get(dep));
            } else if (onStack.exists(dep) && indices.get(dep) < low.get(name)) {
                low.set(name,indices.get(dep));
            }
        }
        if (low.get(name) == indices.get(name)) {
            final group:Array<String> = [];
            while (true) {
                final member = stack.pop();
                onStack.remove(member);
                group.push(member);
                if (member == name) break;
            }
            groups.push(group);
        }
    }

    function walk(expr:Expr,locals:Array<String>,found:Map<String,Bool>):Void {
        switch (expr) {
            case Name(name): if (locals.indexOf(name) < 0) found.set(name,true);
            case Call(selector,args):
                if (nativeCalls == null || !nativeCalls.exists(expr)) found.set(selector,true);
                for (arg in args) walk(arg,locals,found);
            case Section(selector,args):
                found.set(selector,true);
                for (arg in args) walk(arg,locals,found);
            case HostCall(selector,args) | HostSection(selector,args):
                if (currentHosts != null) currentHosts.set(selector,true);
                for (arg in args) walk(arg,locals,found);
            case Sequence(args) | Record(_,args):
                for (arg in args) walk(arg,locals,found);
            case FieldGet(receiver,_) | OptionalFieldGet(receiver,_,_): walk(receiver,locals,found);
            case Match(input,_,handlers):
                walk(input,locals,found); for (handler in handlers) walk(handler,locals,found);
            case Variant(_,_,payload): if (payload != null) walk(payload,locals,found);
            case ValidateResult(value,_,_): walk(value,locals,found);
            case Validate(value,_,success,failure):
                walk(value,locals,found); walk(success,locals,found); walk(failure,locals,found);
            case Conditional(predicate,yes,no):
                walk(predicate,locals,found);
                walk(yes,locals,found);
                walk(no,locals,found);
            case Block(parameters,body): walk(body,parameters.concat(locals),found);
            case Steps(items):
                final inner = locals.copy();
                for (item in items) switch (item) {
                    case Local(name,value): walk(value,inner,found); inner.push(name);
                    default: walk(item,inner,found);
                }
            case Local(_,value): walk(value,locals,found);
            case Binary(_,left,right) | OperatorSection(_,left,right):
                walk(left,locals,found);
                walk(right,locals,found);
            case Apply(callee,arg):
                walk(callee,locals,found);
                if (arg != null) walk(arg,locals,found);
            case HostRef(name): if (currentHosts != null) currentHosts.set(name,true);
            case Numeric(_) | Text(_) | BooleanLiteral(_) | FieldAccessor(_) | FieldSection(_) | Placeholder:
        }
    }
}
