package mira.studio;

import mira.syntax.Expr;
import mira.MiraError;

// Temporary ABI only. Input is a trusted, checked Mira data value, not
// arbitrary external JSON. No parsing, evaluation, type checking or emission.
class ExpressionImport {
    public static function restore(node:Dynamic,forEmission:Bool = false):Expr {
        final child = (item:Dynamic) -> restore(item,forEmission);
        final v:Dynamic = node.value;
        final tag:String = node.tag;
        return switch (tag) {
            case "AstNumeric":
                if (forEmission) {
                    // Emitters copy numeric lexemes verbatim. Admit a narrow
                    // portable decimal spelling, never arbitrary target code.
                    final decimal = ~/^(0|[1-9][0-9]*)(\.[0-9]+)?$/;
                    if (!Std.isOfType(v,String) || !decimal.match(v) || decimal.matched(0) != v || !Math.isFinite(Std.parseFloat(v)))
                        throw new MiraError("Invalid portable numeric lexeme in constructed AST",null,"invalid_ast");
                }
                Numeric(v);
            case "AstText": Text(v);
            case "AstBoolean": BooleanLiteral(v);
            case "AstFieldGet": FieldGet(child(v.record),v.key);
            case "AstConditional": Conditional(child(v.condition),child(v.whenTrue),child(v.whenFalse));
            case "AstSequence": Sequence([for (item in (cast v:Array<Dynamic>)) child(item)]);
            case "AstBinary": Binary(v.symbol,child(v.left),child(v.right));
            case "AstRecord":
                final fields:Array<Dynamic> = v;
                final keys = [for (field in fields) (cast field.key:String)];
                if (forEmission) {
                    final seen = new Map<String,Bool>();
                    for (key in keys) {
                        if (seen.exists(key)) throw new MiraError("Duplicate record key in constructed AST",null,"invalid_ast");
                        seen.set(key,true);
                    }
                }
                Record(keys,[for (field in fields) child(field.value)]);
            default: throw new MiraError("Expression is outside the closed structural round-trip subset",null,"unsupported_ast");
        };
    }
}
