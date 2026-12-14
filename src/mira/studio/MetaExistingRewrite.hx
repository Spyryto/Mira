package mira.studio;

import mira.MiraError;
import mira.syntax.Definition;
import mira.syntax.Expr;
import mira.syntax.ExpressionOrigins;
import haxe.ds.ObjectMap;

// Bootstrap identity adapter: policy lives in Mira; only fresh closed
// replacements cross the inverse ABI. Unchanged nodes are not imported.
class MetaExistingRewrite {
    final definition:Definition;
    final origins:ExpressionOrigins;
    final links:js.lib.WeakMap<Expr>;
    final edits = new ObjectMap<Dynamic,Expr>();
    var visits = 0;
    public var reused(default,null) = 0;
    public var rebuilt(default,null) = 0;
    public var replaced(default,null) = 0;
    public var annotated(default,null) = 0;
    public var sites(default,null) = 0;
    public var anchored(default,null) = 0;
    public var labels(default,null) = 0;

    public function new(definition:Definition,origins:ExpressionOrigins,links:js.lib.WeakMap<Expr>) {
        this.definition = definition;
        this.origins = origins;
        this.links = links;
    }

    function fail(message:String):Dynamic
        throw new MiraError(message,definition.origin,"invalid_meta_ast");

    // Closed subtree types can be checked in isolation with no host or
    // lexical environment. Ordinary source was checked before this step.
    function schema(body:Expr):String {
        final d = new Definition("meta island",[],[],[],definition.origin);
        d.body = body;
        final checked = new mira.types.TypeChecker(origins,mira.HostEnvironment.empty()).check([d]);
        return haxe.Json.stringify(checked[0].schema);
    }

    // Do not trust a modified projection to establish eligibility of the
    // real source node. Mirror the existing inverse ABI's closed subset.
    function closed(node:Expr,depth:Int):Bool {
        if (depth > 256) return false;
        final child = (item:Expr) -> closed(item,depth+1);
        return switch (node) {
            case Numeric(_) | Text(_) | BooleanLiteral(_): true;
            case FieldGet(record,_): child(record);
            case Conditional(condition,yes,no): child(condition) && child(yes) && child(no);
            case Sequence(items) | Record(_,items): !Lambda.exists(items,item -> !child(item));
            case Binary(_,left,right): child(left) && child(right);
            default: false;
        };
    }

    public function apply(batch:Array<Dynamic>):Expr {
        if (batch.length > 10000) return fail("Too many existing meta edits");
        for (edit in batch) {
            if (edit == null || edit.original == null || !links.has(edit.original))
                return fail("Foreign existing meta node");
            final original = links.get(edit.original);
            if (edits.exists(original)) return fail("Duplicate existing meta edit");
            // Reuse the closed-subset importer to forbid lexical or nominal
            // metadata loss. The actual original node (not the projection)
            // supplies the before-type. The stricter M2a importer guards
            // generated lexemes, operators and field keys before checking.
            if (!closed(original,0)) return fail("Existing meta edit requires a closed source expression");
            ExpressionImport.restore(edit.replacement,true);
            final at = origins.get(original);
            final anchor = at == null ? definition.origin : at;
            final scratch = new Definition("meta island",[],[],[],anchor);
            final replacement = new MetaBodyImport(scratch,null,null,origins).restore({
                root:"",body:edit.replacement,annotations:[]
            });
            if (schema(original) != schema(replacement)) return fail("Existing meta changed expression type");
            edits.set(original,replacement);
        }
        final body = walk(definition.body,0);
        if (edits.keys().hasNext()) return fail("Overlapping existing meta edits");
        return body;
    }

    // Only child positions change. Native constructor metadata, original
    // type objects, parameter spellings and unchanged nodes remain intact.
    function walk(expr:Expr,depth:Int):Expr {
        if (depth > 256 || ++visits > 100000) return fail("Existing meta AST exceeds limit");
        if (edits.exists(expr)) {
            final replacement = edits.get(expr);
            edits.remove(expr);
            replaced++;
            return replacement;
        }
        var changed = false;
        final w = (node:Expr) -> {
            final result = walk(node,depth+1);
            if (result != node) changed = true;
            return result;
        };
        final ws = (nodes:Array<Expr>) -> [for (node in nodes) w(node)];
        final out:Expr = switch (expr) {
            case FieldGet(record,key): FieldGet(w(record),key);
            case OptionalFieldGet(record,key,option): OptionalFieldGet(w(record),key,option);
            case Conditional(condition,yes,no): Conditional(w(condition),w(yes),w(no));
            case Validate(value,required,yes,no): Validate(w(value),required,w(yes),w(no));
            case ValidateResult(value,required,result): ValidateResult(w(value),required,result);
            case Variant(sum,tag,payload): Variant(sum,tag,payload == null ? null : w(payload));
            case Match(value,tags,handlers): Match(w(value),tags,ws(handlers));
            case Sequence(items): Sequence(ws(items));
            case Record(keys,values): Record(keys,ws(values));
            case Block(parameters,body): Block(parameters,w(body));
            case Steps(items): Steps(ws(items));
            case Local(name,value): Local(name,w(value));
            case Binary(symbol,left,right): Binary(symbol,w(left),w(right));
            case OperatorSection(symbol,left,right): OperatorSection(symbol,w(left),w(right));
            case Call(selector,args): Call(selector,ws(args));
            case HostCall(selector,args): HostCall(selector,ws(args));
            case Section(selector,args): Section(selector,ws(args));
            case HostSection(selector,args): HostSection(selector,ws(args));
            case Apply(callee,arg): Apply(w(callee),arg == null ? null : w(arg));
            default: expr;
        };
        if (!changed) {
            reused++;
            return expr;
        }
        final result = origins.inheritRebuilt(out,expr);
        rebuilt++;
        // Verify identity, not merely equal-looking metadata values.
        if (origins.annotations(expr) != null) {
            if (origins.annotations(result) != origins.annotations(expr)) return fail("Lost expression annotation identity");
            annotated++;
        }
        if (origins.sitesOf(expr) != null) {
            if (origins.sitesOf(result) != origins.sitesOf(expr)) return fail("Lost binding site identity");
            sites++;
        }
        if (origins.get(expr) != null) {
            if (origins.get(result) != origins.get(expr)) return fail("Lost source origin identity");
            anchored++;
        }
        if (origins.labelsOf(expr) != null) {
            if (origins.labelsOf(result) != origins.labelsOf(expr)) return fail("Lost selector label identity");
            labels++;
        }
        if (origins.bindingOf(expr) != origins.bindingOf(result)) return fail("Lost lexical reference identity");
        return result;
    }
}
