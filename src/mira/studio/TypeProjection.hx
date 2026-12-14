package mira.studio;

import mira.MiraError;
import mira.lex.Token;
import mira.types.Type;
import mira.types.NumericRange;

// Temporary one-way ABI conversion, not type checking or type normalization.
// Nominal names and map identity are distinct. One instance per parse.
class TypeProjection {
    final mapKeys = new haxe.ds.ObjectMap<Dynamic,Dynamic>();
    public final sumMaps:Array<Dynamic> = [];
    final sourceOrder:Bool;
    final visibility:Null<mira.types.TypeVisibility>;
    final owner:Null<String>;
    public function new(sourceOrder:Bool = false,?visibility:mira.types.TypeVisibility,?owner:String) {
        this.sourceOrder = sourceOrder;
        this.visibility = visibility;
        this.owner = owner;
    }

    // Reserve the entry before traversing payloads: back-references terminate.
    function sumMap(name:String,map:Map<String,Null<Type>>,at:Token):Dynamic {
        if (mapKeys.exists(map)) return mapKeys.get(map);
        final entry:Dynamic = {key:"sum:" + sumMaps.length,name:name,nullary:[],payloads:[]};
        mapKeys.set(map,entry);
        sumMaps.push(entry);
        final tags = [for (tag in map.keys()) tag];
        tags.sort(Reflect.compare);
        for (tag in tags) {
            final payload = map.get(tag);
            if (payload == null) (cast entry.nullary:Array<String>).push(tag);
            else (cast entry.payloads:Array<Dynamic>).push({tag:tag,type:project(payload,at)});
        }
        return entry;
    }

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

    function fields(map:Map<String,Type>,at:Token):Array<Dynamic> {
        final keys = [for (key in map.keys()) key];
        if (!sourceOrder) keys.sort(Reflect.compare);
        return [for (key in keys) {key:key,type:project(map.get(key),at)}];
    }

    public function project(t:Type,at:Token):Dynamic {
        final child = (item:Type) -> project(item,at);
        // SumReference retains a template map. Guard every recursive
        // projection, not just the visible top-level registry entry.
        if (visibility != null) switch (t) {
            case NamedType(name,_) if (visibility.opaqueNames.exists(name) && visibility.ownerOf(name) != owner):
                return value("CtOpaque",{name:name,arguments:[]});
            case ParametricNamedType(name,_,args) | SumType(name,_,args) | SumReference(name,_,args)
                if (visibility.opaqueNames.exists(name) && visibility.ownerOf(name) != owner):
                return value("CtOpaque",{name:name,arguments:[for (arg in args) child(arg)]});
            default:
        }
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
            case SumType(name,alternatives,args):
                final entry = sumMap(name,alternatives,at);
                value("CtSum",{name:name,declaration:entry.key,arguments:[for (arg in args) child(arg)],
                    nullary:entry.nullary,payloads:entry.payloads});
            case SumReference(name,template,args):
                final entry = sumMap(name,template,at);
                value("CtSumReference",{name:name,declaration:entry.key,arguments:[for (arg in args) child(arg)]});
            case GrammarRefinedType(name,machine):
                value("CtGrammarRefined",{name:name,machine:{
                    rows:[for (row in machine.rows) row.copy()],
                    accepting:machine.accepting.copy(),nfaStates:machine.nfaStates
                }});
        };
    }
}
