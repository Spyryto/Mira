package mira.types;

import mira.types.Type;

// A small trusted ABI for the existing ordinary Mira GUI constructors.
// The fingerprint pins the checked signatures to the actual descriptor bodies.
// No runtime representation is added: View is an unforgeable phantom type.
class GuiTypes {
    static inline final currentLength = 2893;
    static inline final currentDigest = "8b466128178028f8c1892133b4ddc638a693b639c28aea610b0ab6f4cfee3d00";
    static inline final currentLines = 64;
    static inline final enabledLength = 2665;
    static inline final enabledDigest = "1e7fc0bf37a3aee1fa020db1ae57b2adddd08c5a2fb8e0e05aa4adc38362e69b";
    static inline final enabledLines = 59;
    static inline final libraryLength = 2454;
    // Only these original lines contain trusted executable constructors.
    public static inline final libraryLines = 50;
    static inline final digest = "94b2586c41de417742024d346c31b0a1c96143edd1f67f6426fa134fb85a5277";
    static inline final previousLength = 2336;
    static inline final previousDigest = "4abb49088320d14f200c042d14c5d2c6370d26e9f3b261c03b5c7dc714819021";
    public static function matches(source:String):Bool
        return (source.length == currentLength && haxe.crypto.Sha256.encode(source) == currentDigest)
            || (source.length == enabledLength && haxe.crypto.Sha256.encode(source) == enabledDigest)
            || (source.length == libraryLength && haxe.crypto.Sha256.encode(source) == digest)
            || (source.length == previousLength && haxe.crypto.Sha256.encode(source) == previousDigest);
    public static function prefixLines(source:String):Int {
        if (source.length >= currentLength && matches(source.substr(0,currentLength))) return currentLines;
        if (source.length >= enabledLength && matches(source.substr(0,enabledLength))) return enabledLines;
        if ((source.length >= libraryLength && matches(source.substr(0,libraryLength)))
            || (source.length >= previousLength && matches(source.substr(0,previousLength)))) return libraryLines;
        return 0;
    }

    // Expose a type name, never a constructor or a structural representation.
    // TypeParser uses the ordinary parametric opaque template substitution.
    public static function annotation(name:String):Null<Type> return switch (name) {
        case "View": view(Variable(-1));
        case "No State": root();
        default: null;
    };

    public static function view(state:Type):Type return OpaqueType("#GUI.View",[state]);
    public static function root():Type return OpaqueType("#GUI.NoState",[]);
    public static function renderType():Type {
        final v = view(root());
        return FunctionType([v],v);
    }

    public static function signature(selector:String, fresh:Void->Type,
        scalar:Type->Void, needsState:Type->Void, ?annotations:Array<Null<Type>>):Null<Type> {
        final s = fresh();
        final v = view(s);
        function scalarValue():Type {
            final t = fresh();
            scalar(t);
            return t;
        }
        function transition(?value:Type):Type {
            needsState(s);
            return FunctionType(value == null ? [s] : [s,value],s);
        }
        return switch (selector) {
            case "column:" | "row:": FunctionType([ListType(v)],v);
            case "collapsible:initially open:content:": FunctionType([TextType,BooleanType,v],v);
            case "title:" | "text:" | "led:": FunctionType([scalarValue()],v);
            case "button:on click:": FunctionType([TextType,FunctionType([],fresh())],v);
            case "button:enabled:on click:": FunctionType([TextType,BooleanType,FunctionType([],fresh())],v);
            case "button:update:": FunctionType([TextType,transition()],v);
            case "text input:value:update:": FunctionType([TextType,TextType,transition(TextType)],v);
            case "checkbox:checked:update:" | "toggle:checked:update:": FunctionType([TextType,BooleanType,transition(BooleanType)],v);
            case "choose:value:options:update:" | "tabs:value:options:update:": FunctionType([TextType,TextType,ListType(TextType),transition(TextType)],v);
            case "slider:value:update:" | "stepper:value:update:": FunctionType([TextType,NumberType,transition(NumberType)],v);
            case "state:view:": FunctionType([s,FunctionType([s],v)],view(fresh()));
            case "state:key:view:": FunctionType([s,TextType,FunctionType([s],v)],view(fresh()));
            case "grid:children:": FunctionType([NumberType,ListType(v)],v);
            case "keyed:view:": FunctionType([scalarValue(),v],v);
            case "styled:with:": FunctionType([v,ListType(RecordType(new Map<String,Type>(),fresh()))],v);
            // The checked layer type comes from the exact trusted Mira source.
            case "styled:with styles:" if (annotations != null && annotations.length == 2 && annotations[1] != null):
                FunctionType([v,annotations[1]],v);
            case "each:identified by:view:":
                final item = fresh();
                FunctionType([ListType(item),FunctionType([item],scalarValue()),FunctionType([item],v)],ListType(v));
            default: null;
        };
    }
}
