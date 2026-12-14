package mira.studio;

import mira.MiraError;
import mira.syntax.Definition;
import mira.syntax.Expr;
import mira.syntax.ExpressionOrigins;
import mira.types.Type;
import mira.resolve.Symbols;
import mira.resolve.Mangle;

// Temporary checked bootstrap ABI for fresh AST bodies only. The frontend
// owns declarations, types and selector resolution; the checker owns typing.
// No arbitrary host references, raw code, source reparse or runtime helper.
class MetaBodyImport {
    final definition:Definition;
    final symbols:Symbols;
    final types:Map<String,Type>;
    final origins:ExpressionOrigins;
    final used = new Map<String,Bool>();
    final annotations = new js.lib.WeakMap<Dynamic>();
    var remaining = 0;
    var serial = 0;
    var visits = 0;
    var root:String;

    public function new(definition:Definition,symbols:Symbols,types:Map<String,Type>,origins:ExpressionOrigins) {
        this.definition = definition;
        this.symbols = symbols;
        this.types = types;
        this.origins = origins;
        if (symbols != null) {
            for (name in symbols.hostNames) used.set(name,true);
            for (name in symbols.globals.concat(definition.parameters)) used.set(Mangle.name(name),true);
        }
    }

    function fail(message:String):Dynamic
        throw new MiraError(message,definition.origin,"invalid_meta_ast");

    function text(value:Dynamic):String {
        if (!Std.isOfType(value,String)) return fail("Expected text in meta AST");
        return cast value;
    }

    function array(value:Dynamic):Array<Dynamic> {
        if (!js.Syntax.code("Array.isArray({0})",value)) return fail("Expected list in meta AST");
        return cast value;
    }

    function word(value:Dynamic):String {
        final name = text(value);
        final pattern = ~/^[A-Za-z_][A-Za-z_0-9]*( [A-Za-z_][A-Za-z_0-9]*)*$/;
        if (!pattern.match(name) || pattern.matched(0) != name || name == "_" || Mangle.name(name) == "__miraHost")
            return fail("Invalid meta identifier");
        return name;
    }

    function fresh():String {
        var name:String;
        do { name = "metaGenerated" + serial++; } while (used.exists(Mangle.name(name)));
        used.set(Mangle.name(name),true);
        return name;
    }

    public function restore(expansion:Dynamic):Expr {
        if (expansion == null || origins == null) return fail("Expected meta body with compiler origins");
        root = text(expansion.root);
        for (entry in array(expansion.annotations)) {
            if (entry == null || entry.block == null || entry.block.tag != "AstBlock" || annotations.has(entry.block))
                return fail("Invalid or duplicate meta block annotation");
            annotations.set(entry.block,{types:array(entry.types),used:false});
            remaining++;
        }
        final scope = new Map<String,String>();
        for (name in definition.parameters) scope.set(name,name);
        final result = expression(expansion.body,scope,0);
        if (remaining != 0) return fail("Unattached meta block annotation");
        return result;
    }

    // Same annotation resolver for generated declaration signatures and
    // generated block annotations. No textual type-parser round trip.
    public function signatureType(node:Dynamic,rootName:String):Type {
        root = rootName;
        if (node == null) return fail("Expected meta signature type");
        return switch (text(node.tag)) {
            case "MetaDataType": shape(node.value,0);
            case "MetaCallable": FunctionType([for (item in array(node.value.parameters)) shape(item,0)],shape(node.value.result,0));
            default: fail("Unsupported meta signature type");
        };
    }

    function namedType(name:String):Type {
        return switch (name) {
            case "Number": NumberType;
            case "Integer": IntegerType;
            case "Text": TextType;
            case "Boolean": BooleanType;
            default:
                final found = types == null ? null : types.get(name);
                if (found == null) fail("Unknown visible meta annotation type " + name) else found;
        };
    }

    function shape(node:Dynamic,depth:Int):Type {
        if (node == null || depth > 128) return fail("Invalid or too deep meta annotation");
        final v:Dynamic = node.value;
        return switch (text(node.tag)) {
            case "MetaAtom": namedType(word(v));
            case "MetaSelf": namedType(word(root));
            case "MetaList": ListType(shape(v,depth+1));
            case "MetaRecord":
                final fields = new Map<String,Type>();
                for (field in array(v)) {
                    final key = text(field.key);
                    if (fields.exists(key)) fail("Duplicate meta annotation field " + key);
                    fields.set(key,shape(field.shape,depth+1));
                }
                RecordType(fields,null);
            default: fail("Unsupported meta annotation shape");
        };
    }

    function expression(node:Dynamic,scope:Map<String,String>,depth:Int):Expr {
        if (node == null || depth > 128 || ++visits > 100000) return fail("Invalid or oversized meta AST");
        final v:Dynamic = node.value;
        final child = (item:Dynamic) -> expression(item,scope,depth+1);
        final result:Expr = switch (text(node.tag)) {
            case "AstName":
                final name = word(v);
                if (!scope.exists(name)) fail("Free meta name " + name) else Name(scope.get(name));
            case "AstNumeric": ExpressionImport.restore(node,true);
            case "AstText": Text(text(v));
            case "AstBoolean":
                if (!Std.isOfType(v,Bool)) fail("Invalid meta Boolean") else BooleanLiteral(v);
            case "AstFieldGet": FieldGet(child(v.record),text(v.key));
            case "AstSequence": Sequence([for (item in array(v)) child(item)]);
            case "AstRecord":
                final keys:Array<String> = [];
                final values:Array<Expr> = [];
                for (field in array(v)) {
                    final key = text(field.key);
                    if (keys.indexOf(key) >= 0) fail("Duplicate meta record field " + key);
                    keys.push(key);
                    values.push(child(field.value));
                }
                Record(keys,values);
            case "AstConditional": Conditional(child(v.condition),child(v.whenTrue),child(v.whenFalse));
            case "AstBinary":
                final op = text(v.symbol);
                if (["+", "-", "*", "/", "%", "<", ">", "<=", ">=", "==", "!=", "AND", "OR"].indexOf(op) < 0)
                    fail("Unsupported meta binary operator");
                Binary(op,child(v.left),child(v.right));
            case "AstApply": Apply(child(v.callee),child(v.argument));
            case "AstApplyNullary": Apply(child(v),null);
            case "AstBlock":
                final inner = scope.copy();
                final names:Array<String> = [];
                final parameters:Array<String> = [];
                for (parameter in array(v.parameters)) {
                    final name = word(parameter);
                    if (names.indexOf(name) >= 0) fail("Duplicate meta block parameter " + name);
                    names.push(name);
                    final generated = fresh();
                    parameters.push(generated);
                    inner.set(name,generated);
                }
                final block = Block(parameters,expression(v.body,inner,depth+1));
                if (annotations.has(node)) {
                    final entry:Dynamic = annotations.get(node);
                    if (entry.used) fail("Shared annotated meta block must have distinct occurrences");
                    entry.used = true;
                    remaining--;
                    final slots = array(entry.types);
                    if (slots.length != parameters.length) fail("Wrong meta block annotation arity");
                    final resolved:Array<Null<Type>> = [];
                    for (slot in slots) {
                        final items = array(slot);
                        if (items.length > 1) fail("Invalid meta annotation slot");
                        resolved.push(items.length == 0 ? null : shape(items[0],0));
                    }
                    origins.annotate(block,resolved);
                }
                block;
            case "AstCall":
                final selector = text(v.selector);
                final args = array(v.arguments);
                if (symbols.isHostSelector(selector)) fail("Meta AST cannot invoke a host selector");
                var known = false;
                for (candidate in symbols.functions)
                    if (candidate.selector() == selector && candidate.parameters.length == args.length) known = true;
                if (!known) fail("Unknown visible meta selector " + selector);
                Call(symbols.resolvedSelector(selector),[for (arg in args) child(arg)]);
            case "AstMatch":
                final tags:Array<String> = [];
                final handlers:Array<Expr> = [];
                for (alternative in array(v.alternatives)) {
                    final tag = word(alternative.tag);
                    if (!~/^[A-Z]/.match(tag) || tags.indexOf(tag) >= 0 || alternative.handler == null
                        || alternative.handler.tag != "AstBlock") fail("Invalid meta match alternative " + tag);
                    tags.push(tag);
                    handlers.push(child(alternative.handler));
                }
                if (tags.length == 0) fail("Empty meta match");
                Match(child(v.input),tags,handlers);
            default: fail("Unsupported meta AST constructor " + text(node.tag));
        };
        // Generated nodes have a truthful declaration anchor, not invented
        // source ranges. No source binding identities are falsely attributed.
        return origins.remember(result,definition.origin);
    }
}
