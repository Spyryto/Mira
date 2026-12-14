package mira.studio;

import mira.MiraError;
import mira.lex.Token;
import mira.syntax.Definition;
import mira.types.Type;
import mira.resolve.Mangle;

// Temporary Haxe ABI only. The Mira transformer decides every declaration;
// Modules, Symbols and TypeChecker retain ownership of semantic validation.
class MetaDeclarationImport {
    static function name(value:Dynamic,anchor:Token):String {
        final words = ~/^[A-Za-z_][A-Za-z_0-9]*( [A-Za-z_][A-Za-z_0-9]*)*$/;
        if (!Std.isOfType(value,String) || !words.match(value) || words.matched(0) != value
            || value == "_" || Mangle.name(value) == "__miraHost")
            throw new MiraError("Invalid meta declaration name",anchor,"invalid_meta_ast");
        return cast value;
    }

    public static function restore(node:Dynamic,types:Map<String,Type>,anchor:Token):Definition {
        if (node == null || node.expansion == null || !Std.isOfType(node.expansion.root,String)
            || !js.Syntax.code("Array.isArray({0})",node.parameters))
            throw new MiraError("Invalid meta declaration",anchor,"invalid_meta_ast");
        final parameters:Array<Dynamic> = node.parameters;
        if (parameters.length == 0 || parameters.length > 64)
            throw new MiraError("Meta declarations require 1 to 64 parameters",anchor,"invalid_meta_ast");
        for (p in parameters) if (p == null) throw new MiraError("Invalid meta parameter",anchor,"invalid_meta_ast");
        final labels = [for (p in parameters) name(p.label,anchor)];
        final names = [for (p in parameters) name(p.name,anchor)];
        final d = new Definition("",labels,names,[],anchor,false,[for (_ in names) anchor]);
        final annotations = new MetaBodyImport(d,null,types,null);
        d.parameterAnnotations = [for (p in parameters) annotations.signatureType(p.type,node.expansion.root)];
        d.resultAnnotation = annotations.signatureType(node.result,node.expansion.root);
        d.resultAnnotationOrigin = anchor;
        return d;
    }
}
