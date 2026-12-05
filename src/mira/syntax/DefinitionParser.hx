package mira.syntax;

import mira.MiraError;
import mira.lex.Token;
import mira.lex.Token.TokenKind;
import mira.types.Type;
import mira.types.NativeVariants;

class DefinitionParser {
    public static function parse(tokens:Array<Token>, ?names:Map<String,Type>, ?modulePath:String, ?typeIdentities:Map<String,String>,?prefix:Array<Definition>, ?aliases:Map<String,AliasTemplate>):Array<Definition> {
        if (names == null) names = new Map<String,Type>();
        if (aliases == null) aliases = new Map<String,AliasTemplate>();
        final definitions:Array<Definition> = [];
        final signatures:Array<PublicSignature> = [];
        final signatureNames = new Map<String,Bool>();
        var start = 0;
        var index = 0;
        final brackets:Array<String> = [];

        while (index < tokens.length && tokens[index].kind != End) {
            final token = tokens[index];
            if (token.isSymbol("(") || token.isSymbol("[") || token.isSymbol("{")) {
                brackets.push(token.value);
            } else if (token.isSymbol(")") || token.isSymbol("]") || token.isSymbol("}")) {
                final opening = brackets.pop();
                if ((token.value == ")" && opening != "(")
                    || (token.value == "]" && opening != "[")
                    || (token.value == "}" && opening != "{")) {
                    throw new MiraError("Unmatched closing delimiter " + token.value, token);
                }
            }

            if (token.isSymbol(";") && brackets.length == 0) {
                if (start < index) {
                    final segment = tokens.slice(start,index);
                    final aliasMarker = topLevel(segment,":=");
                    final marker = topLevel(segment,"::");
                    if (aliasMarker >= 0) {
                        if (aliasMarker == 0 || aliasMarker == segment.length-1 || marker >= 0)
                            throw new MiraError("Expected name := Type",segment[aliasMarker]);
                        final header = typeHeader(segment.slice(0,aliasMarker),names,aliases);
                        if (["Number","Integer","Text","Boolean"].indexOf(header.name) >= 0 || names.exists(header.name) || aliases.exists(header.name))
                            throw new MiraError("Duplicate or reserved type " + header.name,segment[0]);
                        final local = names.copy();
                        for (i in 0...header.parameters.length) local.set(header.parameters[i],Variable(-i-1));
                        final body = new TypeParser(segment.slice(aliasMarker+1),segment[aliasMarker+1],local,false,null,aliases).parse();
                        aliases.set(header.name,{arity:header.parameters.length,body:body});
                    } else if (marker > 0 && topLevel(segment.slice(0,marker),":") >= 0) {
                        final signature = PublicSignature.read(segment,names,aliases);
                        if (signatureNames.exists(signature.name))
                            throw new MiraError("Duplicate separate signature " + signature.name,signature.origin);
                        signatureNames.set(signature.name,true);
                        signatures.push(signature);
                    } else if (marker >= 0) {
                        if (marker == 0 || marker == segment.length-1)
                            throw new MiraError("Expected name :: Type",segment[marker]);
                        final header = typeHeader(segment.slice(0,marker),names,aliases);
                        final name = header.name;
                        final identity = typeIdentities != null && typeIdentities.exists(name) ? typeIdentities.get(name) : mira.resolve.ModuleIdentity.qualify(modulePath,name);
                        if (["Number","Integer","Text","Boolean"].indexOf(name) >= 0 || names.exists(name) || aliases.exists(name))
                            throw new MiraError("Duplicate or reserved type " + name,segment[0]);
                        final rhs = segment.slice(marker+1);
                        if (topLevel(rhs,"|") >= 0) {
                            declareSum(name,identity,rhs,names,definitions,header.parameters,aliases);
                        } else {
                            if (header.parameters.length == 0) {
                                final base = new TypeParser(rhs,segment[marker+1],names,false,modulePath == null ? name -> mira.types.ConstantData.grammarPrefix((prefix == null ? [] : prefix).concat(definitions),names,name) : null,aliases).parse();
                                names.set(name,NamedType(identity,base));
                            } else {
                                final local = names.copy();
                                final arguments:Array<Type> = [for (i in 0...header.parameters.length) Variable(-i-1)];
                                for (i in 0...arguments.length) local.set(header.parameters[i],arguments[i]);
                                final base = new TypeParser(rhs,segment[marker+1],local,false,null,aliases).parse();
                                switch (base) {
                                    case RecordType(_,null) | OptionalRecordType(_,_) | ListType(_):
                                        names.set(name,ParametricNamedType(identity,base,arguments));
                                    default:
                                        throw new MiraError("Parametric nominal types currently require a record or list base",segment[0]);
                                }
                            }
                        }
                    } else definitions.push(parseOne(segment,names,aliases));
                }
                start = index + 1;
            }
            index++;
        }

        if (brackets.length != 0) throw new MiraError("Unclosed delimiter", tokens[index]);
        if (start != index) {
            throw new MiraError("Expected ; after definition", tokens[index - 1]);
        }
        // Match only declarations from this source unit. A signature adds
        // annotations to an ordinary definition; it is not a declaration
        // of a new value and cannot accidentally annotate an imported body.
        if (signatures.length > 0) {
            final byName = new Map<String,Definition>();
            for (d in definitions) if (d.isFunction()) {
                final name = d.selector();
                if (byName.exists(name) && signatureNames.exists(name))
                    throw new MiraError("Duplicate implementation for separate signature " + name,d.origin);
                byName.set(name,d);
            }
            for (signature in signatures) {
                final d = byName.get(signature.name);
                if (d == null || d.body != null)
                    throw new MiraError("Missing implementation for separate signature " + signature.name,signature.origin);
                signature.apply(d,false);
            }
        }
        return definitions;
    }

    // Read implementation type headers without resolving their bodies.
    // Used only for explicitly abstract interface declarations.
    public static function typeHeaders(tokens:Array<Token>):Map<String,Int> {
        final result = new Map<String,Int>();
        var start = 0;
        var depth = 0;
        for (i in 0...tokens.length) {
            final t = tokens[i];
            if (t.isSymbol("(") || t.isSymbol("[") || t.isSymbol("{")) depth++;
            else if (t.isSymbol(")") || t.isSymbol("]") || t.isSymbol("}")) depth--;
            else if (depth == 0 && t.isSymbol(";")) {
                final item = tokens.slice(start,i);
                final marker = topLevel(item,"::");
                if (marker > 0 && topLevel(item.slice(0,marker),":") < 0) {
                    final header = typeHeader(item.slice(0,marker),new Map<String,Type>());
                    result.set(header.name,header.parameters.length);
                }
                start = i+1;
            }
        }
        return result;
    }

    // Parameter names are lexical to a sum declaration, not global type names.
    public static function typeHeader(tokens:Array<Token>,names:Map<String,Type>,?aliases:Map<String,AliasTemplate>):{name:String,parameters:Array<String>} {
        final opening = topLevel(tokens,"(");
        if (opening < 0) return {name:readWords(tokens),parameters:[]};
        final name = readWords(tokens.slice(0,opening));
        if (!tokens[tokens.length-1].isSymbol(")"))
            throw new MiraError("Expected closing ) in type declaration",tokens[opening]);
        final parameters:Array<String> = [];
        final arguments = tokens.slice(opening + 1,tokens.length-1);
        if (arguments.length == 0) throw new MiraError("Expected type parameter",tokens[opening]);
        for (part in splitHeader(arguments)) {
            final parameter = readWords(part);
            for (word in part) if (word.value == "where")
                throw new MiraError("Invalid or duplicate type parameter " + parameter,word);
            if (parameter == "_" || names.exists(parameter) || (aliases != null && aliases.exists(parameter))
                || ["Number","Integer","Text","Boolean"].indexOf(parameter) >= 0
                || parameter == name || parameters.indexOf(parameter) >= 0)
                throw new MiraError("Invalid or duplicate type parameter " + parameter,part[0]);
            parameters.push(parameter);
        }
        return {name:name,parameters:parameters};
    }

    // Sum declarations synthesize ordinary constructor definitions, with a
    // trusted canonical Variant body rather than user-forgeable records.
    static function declareSum(name:String,identity:String,tokens:Array<Token>,names:Map<String,Type>,definitions:Array<Definition>,parameters:Array<String>,aliases:Map<String,AliasTemplate>):Void {
        final local = names.copy();
        // Negative ids are declaration-local template slots, never checker ids.
        final arguments:Array<Type> = [for (i in 0...parameters.length) Variable(-i-1)];
        for (i in 0...parameters.length) local.set(parameters[i],arguments[i]);
        final alternatives = new Map<String,Null<Type>>();
        // Only this declaration can see its own back-reference before completion.
        local.set(name,SumReference(identity,alternatives,arguments));
        final tags:Array<String> = [];
        final origins:Array<Token> = [];
        final encodings = new Map<String,Expr>();
        final codes = new Map<String,Bool>();
        final payloadDomains = new Map<String,Bool>();
        final literalDomains = new Map<String,Bool>();
        var rest = tokens[0].isSymbol("|") ? tokens.slice(1) : tokens;
        while (true) {
            final separator = topLevel(rest,"|");
            final part = separator < 0 ? rest : rest.slice(0,separator);
            if (part.length == 0) throw new MiraError("Empty sum alternative",tokens[0]);
            final equals = topLevel(part,"=");
            final variant = annotatedName(equals < 0 ? part : part.slice(0,equals),local,aliases);
            if (equals >= 0) {
                if (parameters.length != 0)
                    throw new MiraError("Scalar variants currently require a nonparametric type",part[0]);
                final literal = part.slice(equals+1);
                var encoded:Expr;
                var key:String;
                if (literal.length == 1 && literal[0].kind == TokenKind.Word && literal[0].value == "_") {
                    if (variant.type == null) throw new MiraError("Native payload encoding requires a payload",part[0]);
                    final domain = NativeVariants.domain(variant.type);
                    if (domain == null) throw new MiraError("Native payload requires a known primitive representation",part[0]);
                    if (payloadDomains.exists(domain)) throw new MiraError("Overlapping native payload domain " + domain,part[0]);
                    payloadDomains.set(domain,true);
                    encoded = Expr.Name("payload");
                    key = "payload:" + domain;
                } else if (variant.type != null) {
                    throw new MiraError("Payload variants require native encoding = _",part[0]);
                } else if (literal.length == 1 && literal[0].kind == TokenKind.Text) {
                    literalDomains.set("string",true);
                    encoded = Expr.Text(literal[0].value);
                    key = "text:" + literal[0].value;
                } else {
                    final signed = literal.length == 2 && literal[0].isSymbol("-") && literal[1].kind == TokenKind.Number;
                    final raw = signed ? "-" + literal[1].value : literal.length == 1 && literal[0].kind == TokenKind.Number ? literal[0].value : "";
                    if (!~/^-?(0|[1-9][0-9]*)$/.match(raw) || Math.abs(Std.parseFloat(raw)) > 9007199254740991.0)
                        throw new MiraError("Scalar variant encoding must be a Text literal or safe integer",part[equals]);
                    final normalized = raw == "-0" ? "0" : raw;
                    encoded = Expr.Numeric(normalized);
                    key = "integer:" + normalized;
                    literalDomains.set("number",true);
                }
                if (codes.exists(key)) throw new MiraError("Duplicate scalar variant encoding",part[equals]);
                codes.set(key,true);
                encodings.set(variant.name,encoded);
            }
            if (!~/^[A-Z][A-Za-z0-9_]*( [A-Za-z_][A-Za-z0-9_]*)*$/.match(variant.name))
                throw new MiraError("Sum constructor must start with an uppercase letter",part[0]);
            if (alternatives.exists(variant.name))
                throw new MiraError("Duplicate sum alternative " + variant.name,part[0]);
            alternatives.set(variant.name,variant.type);
            tags.push(variant.name);
            origins.push(part[0]);
            if (separator < 0) break;
            rest = rest.slice(separator+1);
        }
        if (Lambda.count(encodings) != 0 && Lambda.count(encodings) != tags.length)
            throw new MiraError("Every native variant must have an explicit encoding",tokens[0]);
        for (domain in payloadDomains.keys()) if (literalDomains.exists(domain))
            throw new MiraError("Overlapping native literal and payload domain " + domain,tokens[0]);
        final sum = SumType(identity,alternatives,arguments);
        names.set(name,sum);
        for (i in 0...tags.length) {
            final tag = tags[i];
            final payload = alternatives.get(tag);
            final anchor = origins[i];
            final d = payload == null
                ? new Definition(tag,[],[],[],anchor)
                : new Definition("",[tag],["payload"],[],anchor,false,[anchor]);
            if (payload != null) d.parameterAnnotations = [payload];
            d.resultAnnotation = sum;
            d.resultAnnotationOrigin = anchor;
            d.body = Variant(sum,tag,payload == null ? null : Name("payload"));
            d.scalarValue = encodings.get(tag);
            definitions.push(d);
        }
    }

    // A native body is a fenced Text token: the Mira parser does not parse
    // JavaScript/PHP delimiters, comments or interpolation.
    static function parseExtern(tokens:Array<Token>,names:Map<String,Type>,aliases:Map<String,AliasTemplate>):Definition {
        final equals = topLevel(tokens,"=");
        if (equals < 1 || equals + 4 >= tokens.length || !tokens[equals+2].isSymbol("{") || !tokens[tokens.length-1].isSymbol("}"))
            throw new MiraError("Expected signature = extern {JS expression: Text, PHP body: Text}",tokens[0]);
        // Reuse ordinary signature parsing; a non-executable marker is replaced by the emitter.
        final header = tokens.slice(0,equals+1);
        header.push(new Token(Text,"",tokens[0].line,tokens[0].column,tokens[0].file));
        final d = parseOne(header,names,aliases);
        if (!d.isFunction() || d.resultAnnotation == null || Lambda.exists(d.parameterAnnotations,a -> a == null) || d.typeParameters.length != 0)
            throw new MiraError("Extern requires a fully annotated non-generic selector",tokens[0]);
        final seen = new Map<String,Bool>();
        for (parameter in d.parameters) {
            if (!~/^[A-Za-z_][A-Za-z_0-9]*$/.match(parameter) || mira.resolve.Mangle.name(parameter) != parameter || seen.exists(parameter) || parameter == "__miraHost")
                throw new MiraError("Extern parameter must be a unique native-safe identifier",tokens[0]);
            seen.set(parameter,true);
        }
        final entries = splitHeader(tokens.slice(equals+3,tokens.length-1));
        for (entry in entries) {
            if (entry.length != 4 || entry[0].kind != Word || entry[1].kind != Word || !entry[2].isSymbol(":") || entry[3].kind != Text
                || (entry[1].value != "expression" && entry[1].value != "body") || StringTools.trim(entry[3].value) == "")
                throw new MiraError("Expected JS expression: Text or PHP body: Text (target and form before colon)",tokens[0]);
            final nativeBody:Definition.NativeExternBody = {code:entry[3].value,expression:entry[1].value == "expression"};
            switch (entry[0].value) {
                case "JS" if (d.externJs == null): d.externJs = nativeBody;
                case "PHP" if (d.externPhp == null): d.externPhp = nativeBody;
                default: throw new MiraError("Unknown or duplicate extern target",entry[0]);
            }
        }
        if (!d.isExtern()) throw new MiraError("Extern needs at least one target",tokens[0]);
        d.body = Expr.Text("");
        return d;
    }

    static function parseOne(tokens:Array<Token>,names:Map<String,Type>,aliases:Map<String,AliasTemplate>):Definition {
        var equals = -1;
        var depth = 0;
        for (i in 0...tokens.length) {
            final token = tokens[i];
            if (token.isSymbol("(") || token.isSymbol("[") || token.isSymbol("{")) {
                depth++;
            } else if (token.isSymbol(")") || token.isSymbol("]") || token.isSymbol("}")) {
                depth--;
            } else if (depth == 0 && token.isSymbol("=")) {
                if (equals != -1) throw new MiraError("Unexpected second =", token);
                equals = i;
            }
        }

        // No '=' means an expression statement, such as log "hey there";
        if (equals == -1) {
            return new Definition("", [], [], tokens, tokens[0], true);
        }
        if (equals == 0 || equals == tokens.length - 1) {
            throw new MiraError("A definition needs a name, = and a body", tokens[0]);
        }

        if (tokens[equals+1].kind == Word && tokens[equals+1].value == "extern"
            && equals+2 < tokens.length && tokens[equals+2].isSymbol("{"))
            return parseExtern(tokens,names,aliases);

        var header = tokens.slice(0, equals);
        // Explicit generics belong to the first selector label, not to its identity.
        final colon = topLevel(header,":");
        final typeParameters:Array<String> = [];
        if (colon >= 0) {
            final first = header.slice(0,colon);
            final opening = topLevel(first,"(");
            if (opening >= 0) {
                final generic = typeHeader(first,names,aliases);
                names = names.copy();
                for (i in 0...generic.parameters.length) {
                    final parameter = generic.parameters[i];
                    typeParameters.push(parameter);
                    names.set(parameter,Variable(-i-1));
                }
                header = first.slice(0,opening).concat(header.slice(colon));
            }
        }
        var resultType:Null<Type> = null;
        var resultOrigin:Null<Token> = null;
        final arrow = topLevel(header,"->");
        if (arrow >= 0) {
            resultOrigin = arrow + 1 < header.length ? header[arrow+1] : header[arrow];
            resultType = new TypeParser(header.slice(arrow+1),resultOrigin,names,true,null,aliases).parse();
            header = header.slice(0,arrow);
            if (header.length == 0) throw new MiraError("Expected definition name before ->",tokens[0]);
        }
        final body = tokens.slice(equals + 1);
        final parts = splitHeader(header);

        if (parts.length == 1 && !containsColon(parts[0])) {
            if (arrow >= 0) throw new MiraError("Use name (Type) for a value annotation",resultOrigin);
            final value = annotatedName(header,names,aliases);
            final d = new Definition(value.name, [], [], body, tokens[0]);
            d.nameTokens = header.slice(0,value.name.split(" ").length);
            d.resultAnnotation = value.type;
            d.resultAnnotationOrigin = value.typeOrigin;
            return d;
        }

        final labels:Array<String> = [];
        final parameters:Array<String> = [];
        final parameterOrigins:Array<Token> = [];
        final parameterTokens:Array<Array<Token>> = [];
        final labelTokens:Array<Token> = [];
        final annotations:Array<Null<Type>> = [];
        for (part in parts) {
            final colon = topLevel(part,":");
            if (colon <= 0 || colon == part.length - 1) {
                throw new MiraError("Expected label: parameter", part[0]);
            }
            labels.push(readWords(part.slice(0, colon)));
            for (token in part.slice(0,colon+1)) labelTokens.push(token);
            final parameter = annotatedName(part.slice(colon+1),names,aliases);
            parameters.push(parameter.name);
            parameterOrigins.push(part[colon+1]);
            parameterTokens.push(part.slice(colon+1,colon+1+parameter.name.split(" ").length));
            annotations.push(parameter.type);
        }

        final d = new Definition("", labels, parameters, body, tokens[0], false, parameterOrigins);
        d.parameterTokens = parameterTokens;
        d.labelTokens = labelTokens;
        if (typeParameters.length > 0) {
            if (resultType == null || Lambda.exists(annotations, a -> a == null))
                throw new MiraError("Explicit generic functions require all parameter and result annotations",tokens[0]);
            d.typeParameters = typeParameters;
        }
        d.parameterAnnotations = annotations;
        d.resultAnnotation = resultType;
        d.resultAnnotationOrigin = resultOrigin;
        return d;
    }

    // A binding has the same grammar in both value and parameter headers:
    // multiword name, optionally followed by a single parenthesized type.
    public static function annotatedName(tokens:Array<Token>,?names:Map<String,Type>,?aliases:Map<String,AliasTemplate>):{name:String,type:Null<Type>,typeOrigin:Null<Token>} {
        final opening = topLevel(tokens,"(");
        if (opening < 0) return {name:readWords(tokens),type:null,typeOrigin:null};
        if (opening == 0) throw new MiraError("Expected name before type annotation",tokens[0]);
        final name = readWords(tokens.slice(0,opening));
        if (!tokens[tokens.length-1].isSymbol(")"))
            throw new MiraError("Expected closing ) after type annotation",tokens[opening]);
        final origin = opening + 1 < tokens.length - 1 ? tokens[opening+1] : tokens[opening];
        final type = new TypeParser(tokens.slice(opening+1,tokens.length-1),origin,names,true,null,aliases).parse();
        return {name:name,type:type,typeOrigin:origin};
    }

    public static function splitHeader(tokens:Array<Token>):Array<Array<Token>> {
        final result:Array<Array<Token>> = [];
        var start = 0;
        var depth = 0;
        for (i in 0...tokens.length) {
            final token = tokens[i];
            if (token.isSymbol("(") || token.isSymbol("[") || token.isSymbol("{")) depth++;
            else if (token.isSymbol(")") || token.isSymbol("]") || token.isSymbol("}")) depth--;
            if (depth == 0 && token.isSymbol(",")) {
                if (start == i) throw new MiraError("Empty selector segment", tokens[i]);
                result.push(tokens.slice(start, i));
                start = i + 1;
            }
        }
        if (start == tokens.length) throw new MiraError("Empty final selector segment", tokens[tokens.length - 1]);
        result.push(tokens.slice(start));
        return result;
    }

    static function containsColon(tokens:Array<Token>):Bool {
        return topLevel(tokens,":") >= 0;
    }

    public static function topLevel(tokens:Array<Token>,symbol:String):Int {
        var depth = 0;
        for (i in 0...tokens.length) {
            final token = tokens[i];
            if (depth == 0 && token.isSymbol(symbol)) return i;
            if (token.isSymbol("(") || token.isSymbol("[") || token.isSymbol("{")) depth++;
            else if (token.isSymbol(")") || token.isSymbol("]") || token.isSymbol("}")) depth--;
        }
        return -1;
    }

    static function readWords(tokens:Array<Token>):String {
        if (tokens.length == 0) throw new MiraError("Expected an identifier");
        final parts:Array<String> = [];
        for (token in tokens) {
            if (token.kind != Word) throw new MiraError("Expected an identifier word", token);
            parts.push(token.value);
        }
        return parts.join(" ");
    }
}
