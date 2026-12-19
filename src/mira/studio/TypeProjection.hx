package mira.studio;

import mira.MiraError;
import mira.lex.Token;
import mira.types.Type;
import mira.types.NumericRange;

// Temporary one-way ABI conversion, not type checking or type normalization.
// Nominal names are the canonical names supplied by Haxe. Sum templates and
// grammar machines require a context; reject them rather than losing identity.
class TypeProjection {
    static function value(tag:String,payload:Dynamic):Dynamic return {tag:tag,value:payload};

    static function bound(n:Float,at:Token):Dynamic {
        if (n == Math.NEGATIVE_INFINITY) return {tag:"BelowAll"};
        if (n == Math.POSITIVE_INFINITY) return {tag:"AboveAll"};
        if (!Math.isFinite(n)) throw new MiraError("Unsupported non-finite type bound",at,"unsupported_ast");
        return value("FiniteBound",n);
    }

    static function interval(r:NumericRange,at:Token):Dynamic return {
        low:bound(r.low,at),high:bound(r.high,at),lowClosed:r.lowClosed,highClosed:r.highClosed
    };

    static function fields(map:Map<String,Type>,at:Token):Array<Dynamic> {
        final keys = [for (key in map.keys()) key];
        keys.sort(Reflect.compare);
        return [for (key in keys) {key:key,type:project(map.get(key),at)}];
    }

    public static function project(t:Type,at:Token):Dynamic {
        final child = (item:Type) -> project(item,at);
        return switch (t) {
            case NumberType: {tag:"CtNumber"};
            case IntegerType: {tag:"CtInteger"};
            case TextType: {tag:"CtText"};
            case BooleanType: {tag:"CtBoolean"};
            case Variable(id): value("CtVariable",id);
            case NamedType(name,base): value("CtNamed",{name:name,base:child(base)});
            case OpaqueType(name,args): value("CtOpaque",{name:name,arguments:[for (arg in args) child(arg)]});
            case ParametricNamedType(name,base,args):
                value("CtParametricNamed",{name:name,base:child(base),arguments:[for (arg in args) child(arg)]});
            case RefinedType(base,range): value("CtRefined",{base:child(base),range:interval(range,at)});
            case TextRefinedType(base,choices): value("CtTextRefined",{base:child(base),choices:choices.values.copy()});
            case StructuralType(name,items): value("CtStructural",{name:name,fields:fields(items,at)});
            case ListType(item): value("CtList",child(item));
            case ListRefinedType(base,length): value("CtListRefined",{base:child(base),length:interval(length,at)});
            case FunctionType(parameters,result):
                value("CtFunction",{parameters:[for (arg in parameters) child(arg)],result:child(result)});
            case RecordType(items,tail):
                if (tail == null) value("CtClosedRecord",fields(items,at))
                else value("CtOpenRecord",{fields:fields(items,at),tail:child(tail)});
            case OptionalRecordType(required,optional):
                value("CtOptionalRecord",{required:fields(required,at),optional:fields(optional,at)});
            case SumType(_,_,_) | SumReference(_,_,_):
                throw new MiraError("Unsupported type in AST projection: sum declaration context required",at,"unsupported_ast");
            case GrammarRefinedType(_,_):
                throw new MiraError("Unsupported type in AST projection: GrammarMachine",at,"unsupported_ast");
        };
    }
}
