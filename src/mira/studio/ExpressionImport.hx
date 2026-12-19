package mira.studio;

import mira.syntax.Expr;
import mira.MiraError;

// Temporary ABI only. Input is a trusted, checked Mira data value, not
// arbitrary external JSON. No parsing, evaluation, type checking or emission.
class ExpressionImport {
    public static function restore(node:Dynamic):Expr {
        final v:Dynamic = node.value;
        final tag:String = node.tag;
        return switch (tag) {
            case "AstNumeric": Numeric(v);
            case "AstText": Text(v);
            case "AstBoolean": BooleanLiteral(v);
            case "AstFieldGet": FieldGet(restore(v.record),v.key);
            case "AstConditional": Conditional(restore(v.condition),restore(v.whenTrue),restore(v.whenFalse));
            case "AstSequence": Sequence([for (item in (cast v:Array<Dynamic>)) restore(item)]);
            case "AstBinary": Binary(v.symbol,restore(v.left),restore(v.right));
            case "AstRecord":
                final fields:Array<Dynamic> = v;
                Record([for (field in fields) (cast field.key:String)],
                    [for (field in fields) restore(field.value)]);
            default: throw new MiraError("Expression is outside the closed structural round-trip subset",null,"unsupported_ast");
        };
    }
}
